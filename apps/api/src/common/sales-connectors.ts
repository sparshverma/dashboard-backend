import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { syncSalesLeadsFromConfiguredGoogleSheet } from "./sales-google-sheets";

export interface SalesSourceConnector {
  readonly sourceKey: string;
  refresh(tenantId: string): Promise<number>;
}

@Injectable()
export class GoogleSheetsSalesConnector implements SalesSourceConnector {
  readonly sourceKey = "google-sheets";

  constructor(private readonly prisma: PrismaService) {}

  async refresh(tenantId: string): Promise<number> {
    return syncSalesLeadsFromConfiguredGoogleSheet(this.prisma, tenantId);
  }
}