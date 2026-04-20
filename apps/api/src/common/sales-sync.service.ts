import { Injectable, Logger } from "@nestjs/common";
import { GoogleSheetsSalesConnector } from "./sales-connectors";
import { SalesSyncIssue, type SalesSyncIssueCode } from "./sales-google-sheets";

export type SalesRefreshOutcome = {
  ok: boolean;
  sourceKey: string;
  syncedCount: number;
  errorCode?: SalesSyncIssueCode | "SALES_SYNC_UNKNOWN";
  message?: string;
};

@Injectable()
export class SalesSyncService {
  private readonly logger = new Logger(SalesSyncService.name);

  constructor(private readonly googleSheetsConnector: GoogleSheetsSalesConnector) {}

  async refreshConfiguredSalesSource(tenantId: string): Promise<number> {
    const outcome = await this.refreshConfiguredSalesSourceWithDiagnostics(tenantId);
    return outcome.syncedCount;
  }

  async refreshConfiguredSalesSourceWithDiagnostics(tenantId: string): Promise<SalesRefreshOutcome> {
    try {
      const syncedCount = await this.googleSheetsConnector.refresh(tenantId);

      if (syncedCount > 0) {
        this.logger.log(`Synced ${syncedCount} sales leads for tenant ${tenantId} from ${this.googleSheetsConnector.sourceKey}`);
      }

      return {
        ok: true,
        sourceKey: this.googleSheetsConnector.sourceKey,
        syncedCount,
      };
    } catch (error) {
      if (error instanceof SalesSyncIssue) {
        this.logger.warn(
          `Sales sync issue for tenant ${tenantId} from ${this.googleSheetsConnector.sourceKey} [${error.code}]: ${error.message}`,
        );

        return {
          ok: false,
          sourceKey: this.googleSheetsConnector.sourceKey,
          syncedCount: 0,
          errorCode: error.code,
          message: error.message,
        };
      }

      this.logger.error(
        `Sales sync failed unexpectedly for tenant ${tenantId} from ${this.googleSheetsConnector.sourceKey}`,
        error instanceof Error ? error.stack : undefined,
      );

      return {
        ok: false,
        sourceKey: this.googleSheetsConnector.sourceKey,
        syncedCount: 0,
        errorCode: "SALES_SYNC_UNKNOWN",
        message: "Sales data sync failed due to an unexpected error.",
      };
    }
  }
}