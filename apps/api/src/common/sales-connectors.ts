import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { syncSalesLeadsFromConfiguredGoogleSheet, syncSalesRecordsFromConfiguredGoogleSheet } from "./sales-google-sheets";

export interface SalesSourceConnector {
  readonly sourceKey: string;
  refresh(tenantId: string): Promise<number>;
  refreshRecords(tenantId: string): Promise<{ recordCount: number; categories: string[] }>;
}

@Injectable()
export class GoogleSheetsSalesConnector implements SalesSourceConnector {
  readonly sourceKey = "google-sheets";

  constructor(private readonly prisma: PrismaService) {}

  async refresh(tenantId: string): Promise<number> {
    return syncSalesLeadsFromConfiguredGoogleSheet(this.prisma, tenantId);
  }

  async refreshRecords(tenantId: string): Promise<{ recordCount: number; categories: string[] }> {
    return syncSalesRecordsFromConfiguredGoogleSheet(this.prisma, tenantId);
  }
}