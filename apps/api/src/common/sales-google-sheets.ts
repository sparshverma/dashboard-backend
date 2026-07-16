import { Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { PrismaService } from "../prisma/prisma.service";
import { randomUUID } from "node:crypto";
import { createGoogleSheetsClient, isGoogleServiceAccountConfigured } from "./google-sheets-auth";
import { selectBestSheetTab } from "./sheet-selector";
import {
  extractGoogleSpreadsheetId,
  fetchPublicGoogleSheetRows,
  PublicGoogleSheetIssue,
} from "./google-sheets-public";
import {
  normalizeSalesHeader,
  normalizeSalesStatus,
  normalizeSalesValueEstimate,
  type SalesStatus,
} from "./sales-normalization";
import { getSalesCurrencyDescriptor, normalizeSalesCurrencyCode } from "./sales-currency";
import { recycleThroughPipeline } from "./pipeline-recycle.helper";

const salesSheetLogger = new Logger("SalesGoogleSheets");

export type SalesSyncIssueCode =
  | "GOOGLE_SHEETS_LINK_INVALID"
  | "GOOGLE_SERVICE_ACCOUNT_MISSING"
  | "GOOGLE_SERVICE_ACCOUNT_INVALID"
  | "GOOGLE_ADC_AUTH_FAILED"
  | "GOOGLE_SHEETS_PERMISSION_DENIED"
  | "GOOGLE_SHEETS_READ_FAILED"
  | "GOOGLE_SHEETS_EMPTY"
  | "SHEET_UNRECOGNIZED_SCHEMA";

export class SalesSyncIssue extends Error {
  constructor(
    public readonly code: SalesSyncIssueCode,
    message: string,
  ) {
    super(message);
    this.name = "SalesSyncIssue";
  }
}

export type SalesLeadRecord = {
  source: string;
  externalId: string;
  companyName: string;
  valueEstimate: number;
  status: SalesStatus;
};

type SalesOnboardingAnswers = {
  "sales-required"?: {
    source?: string;
    externalId?: string;
    companyName?: string;
    googleSheetsLink?: string;
  };
};

const SALES_HEADER_GROUPS = {
  source: ["source", "segment", "channel"],
  externalId: ["externalid", "recordid", "id", "leadid", "date", "transactiondate"],
  companyName: ["companyname", "company", "name", "account", "day"],
  valueEstimate: ["valueestimate", "value", "pipelinevalue", "totalrevenue", "totalsales", "revenue", "amount", "total"],
  status: ["status", "stage", "dealstatus", "pipelinestatus"],
} as const;

type HeaderSelection = {
  headerMap: Map<string, number>;
  headerRowIndex: number;
  hasHeaders: boolean;
};

export async function getConfiguredSalesGoogleSheetsLink(prisma: PrismaService, tenantId: string): Promise<string | null> {
  const session = await prisma.onboardingSession.findUnique({
    where: { tenantId },
    select: { answers: true },
  });

  const answers = session?.answers as SalesOnboardingAnswers | null | undefined;
  const salesStep = answers?.["sales-required"];

  if (!salesStep || salesStep.source !== "google-sheets") {
    return null;
  }

  const link = String(salesStep.googleSheetsLink || "").trim();
  return link || null;
}

export async function loadSalesLeadsFromGoogleSheet(link: string): Promise<SalesLeadRecord[]> {
  const spreadsheetId = extractGoogleSpreadsheetId(link);

  if (!spreadsheetId) {
    throw new SalesSyncIssue("GOOGLE_SHEETS_LINK_INVALID", "Sales Google Sheets link is invalid.");
  }

  let rows: unknown[][] = [];
  let publicFetchIssue: SalesSyncIssue | null = null;

  try {
    rows = await fetchPublicGoogleSheetRows(link);
  } catch (error) {
    publicFetchIssue = toSalesSyncIssue(error);
  }

  if (!rows.length) {
    try {
      rows = await loadSalesRowsWithSheetsApi(spreadsheetId);
    } catch (error) {
      const apiIssue = toSalesSyncIssue(error);
      const hasServiceAccount = isGoogleServiceAccountConfigured(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
      if (!hasServiceAccount && publicFetchIssue) {
        throw publicFetchIssue;
      }
      throw apiIssue;
    }
  }

  if (!rows.length) {
    throw new SalesSyncIssue("GOOGLE_SHEETS_EMPTY", "No parseable sales rows were found in the configured Google Sheet.");
  }

  const { headerMap, hasHeaders, headerRowIndex } = findHeaderSelection(rows);
  const dataRowStartIndex = hasHeaders ? headerRowIndex + 1 : 0;
  const dataRows = rows.slice(dataRowStartIndex);

  if (!dataRows.length) {
    throw new SalesSyncIssue("GOOGLE_SHEETS_EMPTY", "The configured Google Sheet has no data rows after headers.");
  }

  return dataRows
    .map((row, index) => parseSalesRow(row, index, headerMap, hasHeaders, dataRowStartIndex))
    .filter((row): row is SalesLeadRecord => row !== null);
}

export async function persistSalesLeads(prisma: PrismaService, tenantId: string, leads: SalesLeadRecord[]) {
  if (leads.length === 0) return;
  const data: Prisma.SalesLeadCreateManyInput[] = leads.map((lead) => ({
    id: randomUUID(),
    tenantId,
    source: lead.source,
    externalId: lead.externalId,
    companyName: lead.companyName,
    valueEstimate: lead.valueEstimate,
    status: lead.status,
    score: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  }));
  await prisma.salesLead.createMany({
    data,
  });

  for (const lead of leads) {
    await recycleThroughPipeline(tenantId, lead.source, lead);
  }
}

export async function syncSalesLeadsFromConfiguredGoogleSheet(prisma: PrismaService, tenantId: string): Promise<number> {
  const link = await getConfiguredSalesGoogleSheetsLink(prisma, tenantId);
  if (!link) {
    return 0;
  }

  const leads = await loadSalesLeadsFromGoogleSheet(link);
  if (leads.length === 0) {
    throw new SalesSyncIssue("GOOGLE_SHEETS_EMPTY", "No parseable sales rows were found in the configured Google Sheet.");
  }

  // Replace strategy: purge all existing leads for this tenant so switching
  // to a different sheet never leaves orphaned rows from the previous source.
  await prisma.salesLead.deleteMany({ where: { tenantId } });
  await persistSalesLeads(prisma, tenantId, leads);
  return leads.length;
}
function buildHeaderMap(row: unknown[] | undefined): Map<string, number> {
  const map = new Map<string, number>();
  if (!row) return map;

  row.forEach((value, index) => {
    const header = normalizeSalesHeader(value);
    if (header && !map.has(header)) {
      map.set(header, index);
    }
  });

  return map;
}

function findHeaderSelection(rows: unknown[][]): HeaderSelection {
  let bestScore = 0;
  let bestMap = new Map<string, number>();
  let bestIndex = -1;

  const maxRowsToInspect = Math.min(rows.length, 4);

  for (let index = 0; index < maxRowsToInspect; index += 1) {
    const map = buildHeaderMap(rows[index]);
    const score = scoreHeaderMap(map);
    if (score > bestScore) {
      bestScore = score;
      bestMap = map;
      bestIndex = index;
    }
  }

  if (bestScore >= 2 && bestIndex >= 0) {
    return { headerMap: bestMap, headerRowIndex: bestIndex, hasHeaders: true };
  }

  return { headerMap: new Map(), headerRowIndex: -1, hasHeaders: false };
}

function scoreHeaderMap(headerMap: Map<string, number>): number {
  let score = 0;

  if (hasMappedHeader(headerMap, SALES_HEADER_GROUPS.valueEstimate)) {
    score += 3;
  }
  if (hasMappedHeader(headerMap, SALES_HEADER_GROUPS.externalId)) {
    score += 2;
  }
  if (hasMappedHeader(headerMap, SALES_HEADER_GROUPS.companyName)) {
    score += 2;
  }
  if (hasMappedHeader(headerMap, SALES_HEADER_GROUPS.status)) {
    score += 1;
  }
  if (hasMappedHeader(headerMap, SALES_HEADER_GROUPS.source)) {
    score += 1;
  }

  return score;
}

function hasMappedHeader(headerMap: Map<string, number>, names: readonly string[]): boolean {
  return names.some((name) => headerMap.has(name));
}

function parseSalesRow(
  row: unknown[],
  index: number,
  headerMap: Map<string, number>,
  hasHeaders: boolean,
  dataRowStartIndex: number,
): SalesLeadRecord | null {
  if (!row.some((cell) => String(cell ?? "").trim().length > 0)) {
    return null;
  }

  const getCell = (names: string[], fallbackIndex: number): unknown => {
    for (const name of names) {
      const mappedIndex = headerMap.get(name);
      if (mappedIndex !== undefined) {
        return row[mappedIndex];
      }
    }

    return hasHeaders ? undefined : row[fallbackIndex];
  };

  const source = String(getCell([...SALES_HEADER_GROUPS.source], 0) || "google-sheets").trim() || "google-sheets";
  const externalIdFallback = `row-${dataRowStartIndex + index + 1}`;
  const externalId = String(getCell([...SALES_HEADER_GROUPS.externalId], 1) || "").trim() || externalIdFallback;
  const companyName = String(
    getCell([...SALES_HEADER_GROUPS.companyName], 2) ||
      getCell(["date", "transactiondate"], 1) ||
      `Lead ${index + 1}`,
  ).trim() || `Lead ${index + 1}`;
  const valueEstimate = normalizeSalesValueEstimate(getCell([...SALES_HEADER_GROUPS.valueEstimate], 3));
  const status = normalizeSalesStatus(getCell([...SALES_HEADER_GROUPS.status], 4));

  if (!externalId) {
    return null;
  }

  return { source, externalId, companyName, valueEstimate, status };
}

async function createSheetsClient(serviceAccountRaw?: string) {
  return createGoogleSheetsClient(
    serviceAccountRaw,
    (message) => new SalesSyncIssue("GOOGLE_SERVICE_ACCOUNT_INVALID", message),
    (message) => new SalesSyncIssue("GOOGLE_ADC_AUTH_FAILED", message),
  );
}

async function loadSalesRowsWithSheetsApi(spreadsheetId: string): Promise<unknown[][]> {
  const sheets = await createSheetsClient(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
  const sheetName = await selectBestSheetTab(spreadsheetId, "sales");
  const response = await sheets.spreadsheets.values.get({ spreadsheetId, range: `${sheetName}!A:Z` });
  return (response.data.values || []) as unknown[][];
}

function toSalesSyncIssue(error: unknown): SalesSyncIssue {
  if (error instanceof SalesSyncIssue) {
    return error;
  }

  if (error instanceof PublicGoogleSheetIssue) {
    return new SalesSyncIssue(error.code, error.message);
  }

  const details = error as { code?: number | string; message?: string };
  const numericCode = typeof details.code === "number" ? details.code : Number.NaN;
  const message = typeof details.message === "string" ? details.message : "Failed to read sales data from Google Sheets.";
  const normalizedMessage = message.toLowerCase();

  if (
    numericCode === 401 ||
    numericCode === 403 ||
    normalizedMessage.includes("permission") ||
    normalizedMessage.includes("forbidden")
  ) {
    return new SalesSyncIssue(
      "GOOGLE_SHEETS_PERMISSION_DENIED",
      "Google Sheets access was denied. Share the sheet with the service account or active ADC identity as a Viewer.",
    );
  }

  if (numericCode === 404 || normalizedMessage.includes("not found")) {
    return new SalesSyncIssue(
      "GOOGLE_SHEETS_LINK_INVALID",
      "The configured Google Sheets link is invalid or no longer accessible.",
    );
  }

  return new SalesSyncIssue("GOOGLE_SHEETS_READ_FAILED", `Failed to read Google Sheets sales data: ${message}`);
}

// ── Transactional Sales Record Functions ──────────────────────────────
// These operate on the new SalesRecord model for true data-analytic parsing.

import { parseSalesSheet, hasSalesHeaders, type ParsedSalesSheet } from "./sales-record-parser";

export async function loadSalesRecordsFromGoogleSheet(
  link: string,
): Promise<ParsedSalesSheet> {
  const spreadsheetId = extractGoogleSpreadsheetId(link);

  if (!spreadsheetId) {
    throw new SalesSyncIssue("GOOGLE_SHEETS_LINK_INVALID", "Google Sheets link is invalid.");
  }

  let rows: unknown[][] = [];
  let publicFetchIssue: SalesSyncIssue | null = null;

  try {
    const publicRows = await fetchPublicGoogleSheetRows(link);
    if (hasSalesHeaders(publicRows)) {
      rows = publicRows;
    } else {
      salesSheetLogger.warn(
        `Public CSV export for spreadsheet ${spreadsheetId} does not contain a recognisable sales header ` +
        `(no date + revenue columns found). The URL likely returned a non-sales tab (e.g. a product catalogue). ` +
        `Falling back to Sheets API tab-selection.`,
      );
    }
  } catch (error) {
    publicFetchIssue = toSalesSyncIssue(error);
  }

  if (!rows.length) {
    try {
      rows = await loadSalesRowsWithSheetsApi(spreadsheetId);
    } catch (error) {
      const apiIssue = toSalesSyncIssue(error);
      const hasServiceAccount = isGoogleServiceAccountConfigured(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
      if (!hasServiceAccount && publicFetchIssue) {
        throw publicFetchIssue;
      }
      throw apiIssue;
    }
  }

  if (!rows.length) {
    throw new SalesSyncIssue("GOOGLE_SHEETS_EMPTY", "The configured Google Sheet has no rows.");
  }

  return parseSalesSheet(rows);
}

export async function persistSalesRecords(
  prisma: PrismaService,
  tenantId: string,
  parsed: ParsedSalesSheet,
): Promise<number> {
  const records = parsed.records;
  if (records.length === 0) return 0;

  const salesRecordsToCreate: Prisma.SalesRecordCreateManyInput[] = [];
  const categoriesToCreate: Prisma.SalesRecordCategoryCreateManyInput[] = [];

  for (const record of records) {
    const recordId = randomUUID();
    const metadata = sanitizeMetadata({
      rawRow: record.rawRow,
      currencyCode: parsed.currencyCode,
      currencySymbol: parsed.currencySymbol,
      productCategory: record.productCategory ?? undefined,
      tableFormat: parsed.tableFormat,
    });

    salesRecordsToCreate.push({
      id: recordId,
      tenantId,
      externalId: record.externalId,
      recordDate: record.recordDate,
      totalValue: record.totalValue,
      covers: record.covers ?? null,
      foodCostPct: record.foodCostPct ?? null,
      laborCostPct: record.laborCostPct ?? null,
      netProfit: record.netProfit ?? null,
      product: record.product ?? null,
      channel: record.channel ?? null,
      metadata: metadata ?? undefined,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    for (const [categoryName, value] of Object.entries(record.categoryValues)) {
      categoriesToCreate.push({
        id: randomUUID(),
        salesRecordId: recordId,
        categoryName,
        value,
      });
    }
  }

  await prisma.$transaction([
    prisma.salesRecord.createMany({ data: salesRecordsToCreate }),
    prisma.salesRecordCategory.createMany({ data: categoriesToCreate }),
  ]);

  for (const record of records) {
    await recycleThroughPipeline(tenantId, "sales-record", record);
  }

  return records.length;
}

export async function syncSalesRecordsFromConfiguredGoogleSheet(
  prisma: PrismaService,
  tenantId: string,
): Promise<{ recordCount: number; categories: string[]; currencyCode: string | null }> {
  const link = await getConfiguredSalesGoogleSheetsLink(prisma, tenantId);
  if (!link) {
    return { recordCount: 0, categories: [], currencyCode: null };
  }

  const parsed = await loadSalesRecordsFromGoogleSheet(link);

  if (parsed.records.length === 0) {
    // Persist any currency we did manage to infer, then raise a typed issue so
    // operators see exactly which headers were detected and can extend the
    // alias sets in sales-record-parser.ts.
    await persistInferredSalesCurrency(prisma, tenantId, parsed);
    salesSheetLogger.warn(
      `Sales sheet for tenant ${tenantId} parsed 0 records | dateColumn=${parsed.dateColumn ?? "<none>"} totalColumn=${parsed.totalColumn ?? "<none>"} categories=[${parsed.categories.join(", ")}] currency=${parsed.currencyCode ?? "<none>"}`,
    );
    throw new SalesSyncIssue(
      "SHEET_UNRECOGNIZED_SCHEMA",
      `The configured sales Google Sheet was read but no records could be parsed. Detected date column: ${parsed.dateColumn ?? "none"}, total column: ${parsed.totalColumn ?? "none"}, categories: ${parsed.categories.length}. Check that the sheet has a recognised date column and at least one numeric revenue column.`,
    );
  }

  // Replace strategy: purge all existing records for this tenant so switching
  // to a different sheet never leaves orphaned rows from the previous source.
  // SalesRecordCategory rows cascade-delete automatically via onDelete: Cascade.
  await prisma.salesRecord.deleteMany({ where: { tenantId } });
  const recordCount = await persistSalesRecords(prisma, tenantId, parsed);
  await persistInferredSalesCurrency(prisma, tenantId, parsed);
  return { recordCount, categories: parsed.categories, currencyCode: parsed.currencyCode };
}

async function persistInferredSalesCurrency(
  prisma: PrismaService,
  tenantId: string,
  parsed: ParsedSalesSheet,
) {
  const currencyCode = normalizeSalesCurrencyCode(parsed.currencyCode);
  if (!currencyCode) return;

  const session = await prisma.onboardingSession.findUnique({
    where: { tenantId },
    select: { id: true, answers: true },
  });

  if (!session) return;

  const answers =
    session.answers && typeof session.answers === "object" && !Array.isArray(session.answers)
      ? ({ ...(session.answers as Record<string, unknown>) } satisfies Record<string, unknown>)
      : {};

  const existingSalesPayload =
    answers["sales-required"] && typeof answers["sales-required"] === "object" && !Array.isArray(answers["sales-required"])
      ? ({ ...(answers["sales-required"] as Record<string, unknown>) } satisfies Record<string, unknown>)
      : {};

  const descriptor = getSalesCurrencyDescriptor(currencyCode);
  const nextSalesPayload = {
    ...existingSalesPayload,
    currency: currencyCode,
    currencySymbol: descriptor?.symbol ?? parsed.currencySymbol ?? null,
    currencyDisplayName: descriptor?.displayName ?? parsed.currencyDisplayName ?? null,
    currencySource: parsed.currencySource ?? "text",
  };

  await prisma.onboardingSession.update({
    where: { id: session.id },
    data: {
      answers: {
        ...answers,
        "sales-required": nextSalesPayload,
      },
    },
  });

  await prisma.onboardingStep.upsert({
    where: {
      sessionId_stepKey: {
        sessionId: session.id,
        stepKey: "sales-required",
      },
    },
    update: {
      payload: nextSalesPayload,
    },
    create: {
      sessionId: session.id,
      stepKey: "sales-required",
      payload: nextSalesPayload,
    },
  });
}

function sanitizeMetadata(data: unknown): any {
  if (data === undefined) return null;
  if (data === null) return null;
  if (Array.isArray(data)) {
    return data.map(sanitizeMetadata);
  }
  if (typeof data === "object") {
    const obj: any = {};
    for (const [key, value] of Object.entries(data)) {
      obj[key] = sanitizeMetadata(value);
    }
    return obj;
  }
  return data;
}
