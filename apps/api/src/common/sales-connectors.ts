import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { syncSalesLeadsFromConfiguredGoogleSheet, syncSalesRecordsFromConfiguredGoogleSheet } from "./sales-google-sheets";
import { encrypt, decrypt } from "./crypto-helper";
import axios from "axios";
import { randomUUID } from "node:crypto";
import { recycleThroughPipeline } from "./pipeline-recycle.helper";

export interface SalesSourceConnector {
  readonly sourceKey: string;
  refresh(tenantId: string): Promise<number>;
  refreshRecords(tenantId: string): Promise<{ recordCount: number; categories: string[]; currencyCode: string | null }>;
}

function chunkArray<T>(array: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }
  return chunks;
}

@Injectable()
export class GoogleSheetsSalesConnector implements SalesSourceConnector {
  readonly sourceKey = "google-sheets";

  constructor(private readonly prisma: PrismaService) {}

  async refresh(tenantId: string): Promise<number> {
    return syncSalesLeadsFromConfiguredGoogleSheet(this.prisma, tenantId);
  }

  async refreshRecords(tenantId: string): Promise<{ recordCount: number; categories: string[]; currencyCode: string | null }> {
    return syncSalesRecordsFromConfiguredGoogleSheet(this.prisma, tenantId);
  }
}

@Injectable()
export class HubspotSalesConnector implements SalesSourceConnector {
  readonly sourceKey = "hubspot";
  private readonly logger = new Logger(HubspotSalesConnector.name);

  constructor(private readonly prisma: PrismaService) {}

  private async getAccessToken(tenantId: string): Promise<string> {
    const cred = await this.prisma.integrationCredential.findUnique({
      where: {
        tenantId_provider: {
          tenantId,
          provider: "hubspot",
        },
      },
    });

    if (!cred) {
      throw new Error("HubSpot integration not configured. Please connect your account.");
    }

    if (new Date() >= new Date(cred.expiresAt)) {
      this.logger.log(`HubSpot access token expired for tenant ${tenantId}. Refreshing...`);
      const decryptedRefreshToken = decrypt(cred.refreshToken);

      try {
        const response = await axios.post("https://api.hubapi.com/oauth/v1/token", new URLSearchParams({
          grant_type: "refresh_token",
          client_id: process.env.HUBSPOT_CLIENT_ID || "",
          client_secret: process.env.HUBSPOT_CLIENT_SECRET || "",
          refresh_token: decryptedRefreshToken,
        }), {
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
        });

        const { access_token, refresh_token, expires_in } = response.data;

        const expiresAt = new Date();
        expiresAt.setSeconds(expiresAt.getSeconds() + expires_in);

        await this.prisma.integrationCredential.update({
          where: { id: cred.id },
          data: {
            accessToken: encrypt(access_token),
            refreshToken: refresh_token ? encrypt(refresh_token) : cred.refreshToken,
            expiresAt,
          },
        });

        return access_token;
      } catch (error) {
        this.logger.error(`Failed to refresh HubSpot token: ${error instanceof Error ? error.message : String(error)}`);
        throw new Error("Failed to refresh HubSpot credentials. Please re-authenticate.");
      }
    }

    return decrypt(cred.accessToken);
  }

  async refresh(tenantId: string): Promise<number> {
    const token = await this.getAccessToken(tenantId);
    
    this.logger.log(`Fetching HubSpot leads for tenant ${tenantId}...`);
    try {
      const contacts: any[] = [];
      let after: string | undefined = undefined;
      let hasMore = true;
      const maxRecords = 10000;

      while (hasMore && contacts.length < maxRecords) {
        const response = await axios.get("https://api.hubapi.com/crm/v3/objects/contacts", {
          headers: { Authorization: `Bearer ${token}` },
          params: {
            limit: 100,
            properties: "firstname,lastname,company,email",
            after: after ?? undefined,
          },
        });

        const pageResults = response.data.results || [];
        contacts.push(...pageResults);
        
        after = response.data.paging?.next?.after;
        hasMore = !!after && pageResults.length > 0;
      }

      if (contacts.length === 0) return 0;

      await this.prisma.salesLead.deleteMany({ where: { tenantId } });

      const data: Prisma.SalesLeadCreateManyInput[] = contacts.map((contact: any) => ({
        id: randomUUID(),
        tenantId,
        source: "hubspot",
        externalId: contact.id,
        companyName: contact.properties.company || `${contact.properties.firstname || "HubSpot"} ${contact.properties.lastname || "Contact"}`,
        valueEstimate: 0,
        status: "lead",
        score: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      const chunks = chunkArray(data, 1000);
      for (const chunk of chunks) {
        await this.prisma.salesLead.createMany({ data: chunk });
      }

      return contacts.length;
    } catch (error) {
      this.logger.error(`Failed to sync HubSpot leads: ${error instanceof Error ? error.message : String(error)}`);
      throw new Error(`HubSpot lead synchronization failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async refreshRecords(tenantId: string): Promise<{ recordCount: number; categories: string[]; currencyCode: string | null }> {
    const token = await this.getAccessToken(tenantId);
    
    this.logger.log(`Fetching HubSpot deals for tenant ${tenantId}...`);
    try {
      const deals: any[] = [];
      let after: string | undefined = undefined;
      let hasMore = true;
      const maxRecords = 10000;

      while (hasMore && deals.length < maxRecords) {
        const response = await axios.get("https://api.hubapi.com/crm/v3/objects/deals", {
          headers: { Authorization: `Bearer ${token}` },
          params: {
            limit: 100,
            properties: "dealname,amount,closedate,pipeline",
            after: after ?? undefined,
          },
        });

        const pageResults = response.data.results || [];
        deals.push(...pageResults);

        after = response.data.paging?.next?.after;
        hasMore = !!after && pageResults.length > 0;
      }

      if (deals.length === 0) {
        return { recordCount: 0, categories: [], currencyCode: "USD" };
      }

      await this.prisma.salesRecord.deleteMany({ where: { tenantId } });

      const salesRecordsToCreate: Prisma.SalesRecordCreateManyInput[] = [];
      const categoriesToCreate: Prisma.SalesRecordCategoryCreateManyInput[] = [];
      const categories = new Set<string>();

      for (const deal of deals) {
        const recordId = randomUUID();
        const amount = deal.properties.amount ? parseFloat(deal.properties.amount) : 0;
        const pipeline = deal.properties.pipeline || "Standard Pipeline";
        categories.add(pipeline);

        salesRecordsToCreate.push({
          id: recordId,
          tenantId,
          externalId: deal.id,
          recordDate: deal.properties.closedate ? new Date(deal.properties.closedate) : new Date(),
          totalValue: amount,
          covers: null,
          foodCostPct: null,
          laborCostPct: null,
          netProfit: null,
          product: null,
          channel: "hubspot",
          metadata: {
            pipeline,
            dealname: deal.properties.dealname,
          },
          createdAt: new Date(),
          updatedAt: new Date(),
        });

        categoriesToCreate.push({
          id: randomUUID(),
          salesRecordId: recordId,
          categoryName: pipeline,
          value: amount,
        });
      }

      const recordChunks = chunkArray(salesRecordsToCreate, 1000);
      const categoryChunks = chunkArray(categoriesToCreate, 1000);

      await this.prisma.$transaction(async (tx) => {
        for (const chunk of recordChunks) {
          await tx.salesRecord.createMany({ data: chunk });
        }
        for (const chunk of categoryChunks) {
          await tx.salesRecordCategory.createMany({ data: chunk });
        }
      });

      return {
        recordCount: deals.length,
        categories: Array.from(categories),
        currencyCode: "USD",
      };
    } catch (error) {
      this.logger.error(`Failed to sync HubSpot records: ${error instanceof Error ? error.message : String(error)}`);
      throw new Error(`HubSpot records synchronization failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

@Injectable()
export class SalesforceSalesConnector implements SalesSourceConnector {
  readonly sourceKey = "salesforce";
  private readonly logger = new Logger(SalesforceSalesConnector.name);

  constructor(private readonly prisma: PrismaService) {}

  private async getAccessToken(tenantId: string): Promise<{ token: string; instanceUrl: string }> {
    const cred = await this.prisma.integrationCredential.findUnique({
      where: {
        tenantId_provider: {
          tenantId,
          provider: "salesforce",
        },
      },
    });

    if (!cred) {
      throw new Error("Salesforce integration not configured. Please connect your account.");
    }

    let parsedAccess: { token: string; instanceUrl: string };
    try {
      parsedAccess = JSON.parse(decrypt(cred.accessToken));
    } catch {
      // Fallback if the token was stored as a raw string previously
      parsedAccess = { token: decrypt(cred.accessToken), instanceUrl: "https://login.salesforce.com" };
    }

    if (new Date() >= new Date(cred.expiresAt)) {
      this.logger.log(`Salesforce access token expired for tenant ${tenantId}. Refreshing...`);
      
      let refreshToken = "";
      try {
        const parsedRefresh = JSON.parse(decrypt(cred.refreshToken));
        refreshToken = parsedRefresh.token;
      } catch {
        refreshToken = decrypt(cred.refreshToken);
      }

      try {
        const response = await axios.post("https://login.salesforce.com/services/oauth2/token", new URLSearchParams({
          grant_type: "refresh_token",
          client_id: process.env.SALESFORCE_CLIENT_ID || "",
          client_secret: process.env.SALESFORCE_CLIENT_SECRET || "",
          refresh_token: refreshToken,
        }), {
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
        });

        const { access_token, expires_in, instance_url } = response.data;
        const newInstanceUrl = instance_url || parsedAccess.instanceUrl;

        const expiresAt = new Date();
        if (expires_in) {
          expiresAt.setSeconds(expiresAt.getSeconds() + parseInt(expires_in));
        } else {
          expiresAt.setHours(expiresAt.getHours() + 2);
        }

        await this.prisma.integrationCredential.update({
          where: { id: cred.id },
          data: {
            accessToken: encrypt(JSON.stringify({ token: access_token, instanceUrl: newInstanceUrl })),
            expiresAt,
          },
        });

        return { token: access_token, instanceUrl: newInstanceUrl };
      } catch (error) {
        this.logger.error(`Failed to refresh Salesforce token: ${error instanceof Error ? error.message : String(error)}`);
        throw new Error("Failed to refresh Salesforce credentials. Please re-authenticate.");
      }
    }

    return parsedAccess;
  }

  async refresh(tenantId: string): Promise<number> {
    const { token, instanceUrl } = await this.getAccessToken(tenantId);
    const baseUrl = instanceUrl.replace(/\/$/, "");
    
    this.logger.log(`Fetching Salesforce leads for tenant ${tenantId} via ${baseUrl}...`);
    try {
      const leads: any[] = [];
      let nextUrl: string | undefined = undefined;
      let hasMore = true;
      const maxRecords = 10000;

      const response = await axios.get(`${baseUrl}/services/data/v57.0/query`, {
        headers: { Authorization: `Bearer ${token}` },
        params: { q: "SELECT Id, Name, Company, Status FROM Lead" },
      });

      leads.push(...(response.data.records || []));
      nextUrl = response.data.nextRecordsUrl;
      hasMore = !response.data.done && !!nextUrl;

      while (hasMore && leads.length < maxRecords && nextUrl) {
        const pageResponse = await axios.get(`${baseUrl}${nextUrl}`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        const pageRecords = pageResponse.data.records || [];
        leads.push(...pageRecords);

        nextUrl = pageResponse.data.nextRecordsUrl;
        hasMore = !pageResponse.data.done && !!nextUrl;
      }

      if (leads.length === 0) return 0;

      await this.prisma.salesLead.deleteMany({ where: { tenantId } });

      const data: Prisma.SalesLeadCreateManyInput[] = leads.map((lead: any) => ({
        id: randomUUID(),
        tenantId,
        source: "salesforce",
        externalId: lead.Id,
        companyName: lead.Company || lead.Name,
        valueEstimate: 0,
        status: lead.Status || "lead",
        score: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      const chunks = chunkArray(data, 1000);
      for (const chunk of chunks) {
        await this.prisma.salesLead.createMany({ data: chunk });
      }

      // Recycle fetched leads through the data cleaning pipeline
      for (const lead of leads) {
        void recycleThroughPipeline(tenantId, "salesforce", lead);
      }

      return leads.length;
    } catch (error) {
      this.logger.error(`Failed to sync Salesforce leads: ${error instanceof Error ? error.message : String(error)}`);
      throw new Error(`Salesforce lead synchronization failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async refreshRecords(tenantId: string): Promise<{ recordCount: number; categories: string[]; currencyCode: string | null }> {
    const { token, instanceUrl } = await this.getAccessToken(tenantId);
    const baseUrl = instanceUrl.replace(/\/$/, "");
    
    this.logger.log(`Fetching Salesforce opportunities for tenant ${tenantId} via ${baseUrl}...`);
    try {
      const opportunities: any[] = [];
      let nextUrl: string | undefined = undefined;
      let hasMore = true;
      const maxRecords = 10000;

      const response = await axios.get(`${baseUrl}/services/data/v57.0/query`, {
        headers: { Authorization: `Bearer ${token}` },
        params: { q: "SELECT Id, Name, Amount, CloseDate, StageName FROM Opportunity" },
      });

      opportunities.push(...(response.data.records || []));
      nextUrl = response.data.nextRecordsUrl;
      hasMore = !response.data.done && !!nextUrl;

      while (hasMore && opportunities.length < maxRecords && nextUrl) {
        const pageResponse = await axios.get(`${baseUrl}${nextUrl}`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        const pageRecords = pageResponse.data.records || [];
        opportunities.push(...pageRecords);

        nextUrl = pageResponse.data.nextRecordsUrl;
        hasMore = !pageResponse.data.done && !!nextUrl;
      }

      if (opportunities.length === 0) {
        return { recordCount: 0, categories: [], currencyCode: "USD" };
      }

      await this.prisma.salesRecord.deleteMany({ where: { tenantId } });

      const salesRecordsToCreate: Prisma.SalesRecordCreateManyInput[] = [];
      const categoriesToCreate: Prisma.SalesRecordCategoryCreateManyInput[] = [];
      const categories = new Set<string>();

      for (const opp of opportunities) {
        const recordId = randomUUID();
        const amount = opp.Amount ? parseFloat(opp.Amount) : 0;
        const stage = opp.StageName || "Prospecting";
        categories.add(stage);

        salesRecordsToCreate.push({
          id: recordId,
          tenantId,
          externalId: opp.Id,
          recordDate: opp.CloseDate ? new Date(opp.CloseDate) : new Date(),
          totalValue: amount,
          covers: null,
          foodCostPct: null,
          laborCostPct: null,
          netProfit: null,
          product: null,
          channel: "salesforce",
          metadata: {
            stage,
            opportunityName: opp.Name,
          },
          createdAt: new Date(),
          updatedAt: new Date(),
        });

        categoriesToCreate.push({
          id: randomUUID(),
          salesRecordId: recordId,
          categoryName: stage,
          value: amount,
        });
      }

      const recordChunks = chunkArray(salesRecordsToCreate, 1000);
      const categoryChunks = chunkArray(categoriesToCreate, 1000);

      await this.prisma.$transaction(async (tx) => {
        for (const chunk of recordChunks) {
          await tx.salesRecord.createMany({ data: chunk });
        }
        for (const chunk of categoryChunks) {
          await tx.salesRecordCategory.createMany({ data: chunk });
        }
      });

      // Recycle fetched opportunities through the data cleaning pipeline
      for (const opp of opportunities) {
        void recycleThroughPipeline(tenantId, "salesforce", opp);
      }

      return {
        recordCount: opportunities.length,
        categories: Array.from(categories),
        currencyCode: "USD",
      };
    } catch (error) {
      this.logger.error(`Failed to sync Salesforce records: ${error instanceof Error ? error.message : String(error)}`);
      throw new Error(`Salesforce records synchronization failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

@Injectable()
export class CsvExcelSalesConnector implements SalesSourceConnector {
  readonly sourceKey = "csv-excel";

  constructor(private readonly prisma: PrismaService) {}

  async refresh(tenantId: string): Promise<number> {
    await this.syncLeadsToRecords(tenantId);
    return this.prisma.salesLead.count({
      where: { tenantId },
    });
  }

  async refreshRecords(tenantId: string): Promise<{ recordCount: number; categories: string[]; currencyCode: string | null }> {
    await this.syncLeadsToRecords(tenantId);

    const recordCount = await this.prisma.salesRecord.count({
      where: { tenantId },
    });

    const categories = await this.prisma.salesRecordCategory.findMany({
      where: { salesRecord: { tenantId } },
      select: { categoryName: true },
      distinct: ["categoryName"],
    });

    const session = await this.prisma.onboardingSession.findUnique({
      where: { tenantId },
      select: { answers: true },
    });

    const answers = session?.answers as any;
    const salesStep = answers?.["sales-required"];
    const currencyCode = salesStep?.currency || null;

    return {
      recordCount,
      categories: categories.map((c) => c.categoryName),
      currencyCode,
    };
  }

  private async syncLeadsToRecords(tenantId: string): Promise<void> {
    const leads = await this.prisma.salesLead.findMany({
      where: { tenantId },
    });

    for (const lead of leads) {
      const record = await this.prisma.salesRecord.upsert({
        where: { tenantId_externalId: { tenantId, externalId: lead.externalId } },
        create: {
          tenantId,
          externalId: lead.externalId,
          recordDate: lead.createdAt || new Date(),
          totalValue: lead.valueEstimate,
          channel: lead.source || "csv-excel",
          product: lead.companyName,
        },
        update: {
          totalValue: lead.valueEstimate,
          channel: lead.source || "csv-excel",
          product: lead.companyName,
        },
      });

      await this.prisma.salesRecordCategory.upsert({
        where: {
          salesRecordId_categoryName: {
            salesRecordId: record.id,
            categoryName: lead.status || "new",
          },
        },
        create: {
          salesRecordId: record.id,
          categoryName: lead.status || "new",
          value: lead.valueEstimate,
        },
        update: {
          value: lead.valueEstimate,
        },
      });
    }
  }
}
