import { Injectable, Logger } from "@nestjs/common";
import { GoogleSheetsSalesConnector } from "./sales-connectors";
import { SalesSyncIssue, type SalesSyncIssueCode } from "./sales-google-sheets";
import { IngestionService } from "./ingestion.service";

export type SalesRefreshOutcome = {
  ok: boolean;
  sourceKey: string;
  syncedCount: number;
  errorCode?: SalesSyncIssueCode | "SALES_SYNC_UNKNOWN";
  message?: string;
};

export type SalesRecordsRefreshOutcome = {
  ok: boolean;
  sourceKey: string;
  syncedCount: number;
  categories: string[];
  currencyCode: string | null;
  errorCode?: SalesSyncIssueCode | "SALES_SYNC_UNKNOWN";
  message?: string;
};

@Injectable()
export class SalesSyncService {
  private readonly logger = new Logger(SalesSyncService.name);
  private readonly activeSourceSyncs = new Map<string, Promise<SalesRefreshOutcome>>();
  private readonly activeRecordsSyncs = new Map<string, Promise<SalesRecordsRefreshOutcome>>();

  constructor(
    private readonly googleSheetsConnector: GoogleSheetsSalesConnector,
    private readonly ingestion: IngestionService,
  ) {}

  async refreshConfiguredSalesSource(tenantId: string): Promise<number> {
    const outcome = await this.refreshConfiguredSalesSourceWithDiagnostics(tenantId);
    return outcome.syncedCount;
  }

  async refreshConfiguredSalesSourceWithDiagnostics(tenantId: string): Promise<SalesRefreshOutcome> {
    if (this.activeSourceSyncs.has(tenantId)) {
      this.logger.debug(`Sales source sync already in progress for tenant ${tenantId}, waiting for it to finish...`);
      return this.activeSourceSyncs.get(tenantId)!;
    }

    const syncPromise = this._doRefreshConfiguredSalesSourceWithDiagnostics(tenantId).finally(() => {
      this.activeSourceSyncs.delete(tenantId);
    });

    this.activeSourceSyncs.set(tenantId, syncPromise);
    return syncPromise;
  }

  private async _doRefreshConfiguredSalesSourceWithDiagnostics(tenantId: string): Promise<SalesRefreshOutcome> {
    try {
      const syncedCount = await this.googleSheetsConnector.refresh(tenantId);

      if (syncedCount > 0) {
        this.logger.log(`Synced ${syncedCount} sales leads for tenant ${tenantId} from ${this.googleSheetsConnector.sourceKey}`);
      }
      
      await this.ingestion.logSyncSuccess(tenantId, "sales", syncedCount);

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

        await this.ingestion.logSyncError(tenantId, "sales", error.code, error.message);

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

      const msg = error instanceof Error ? error.message : "Sales data sync failed due to an unexpected error.";
      await this.ingestion.logSyncError(tenantId, "sales", "SALES_SYNC_UNKNOWN", msg);

      return {
        ok: false,
        sourceKey: this.googleSheetsConnector.sourceKey,
        syncedCount: 0,
        errorCode: "SALES_SYNC_UNKNOWN",
        message: "Sales data sync failed due to an unexpected error.",
      };
    }
  }

  async refreshConfiguredSalesRecords(tenantId: string): Promise<number> {
    const outcome = await this.refreshConfiguredSalesRecordsWithDiagnostics(tenantId);
    return outcome.syncedCount;
  }

  async refreshConfiguredSalesRecordsWithDiagnostics(tenantId: string): Promise<SalesRecordsRefreshOutcome> {
    if (this.activeRecordsSyncs.has(tenantId)) {
      this.logger.debug(`Sales records sync already in progress for tenant ${tenantId}, waiting for it to finish...`);
      return this.activeRecordsSyncs.get(tenantId)!;
    }

    const syncPromise = this._doRefreshConfiguredSalesRecordsWithDiagnostics(tenantId).finally(() => {
      this.activeRecordsSyncs.delete(tenantId);
    });

    this.activeRecordsSyncs.set(tenantId, syncPromise);
    return syncPromise;
  }

  private async _doRefreshConfiguredSalesRecordsWithDiagnostics(tenantId: string): Promise<SalesRecordsRefreshOutcome> {
    try {
      const result = await this.googleSheetsConnector.refreshRecords(tenantId);

      if (result.recordCount > 0) {
        this.logger.log(`Synced ${result.recordCount} sales records for tenant ${tenantId} from ${this.googleSheetsConnector.sourceKey}`);
      }

      return {
        ok: true,
        sourceKey: this.googleSheetsConnector.sourceKey,
        syncedCount: result.recordCount,
        categories: result.categories,
        currencyCode: result.currencyCode,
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
          categories: [],
          currencyCode: null,
          errorCode: error.code,
          message: error.message,
        };
      }

      this.logger.error(
        `Sales record sync failed unexpectedly for tenant ${tenantId} from ${this.googleSheetsConnector.sourceKey}`,
        error instanceof Error ? error.stack : undefined,
      );

      return {
        ok: false,
        sourceKey: this.googleSheetsConnector.sourceKey,
        syncedCount: 0,
        categories: [],
        currencyCode: null,
        errorCode: "SALES_SYNC_UNKNOWN",
        message: "Sales record data sync failed due to an unexpected error.",
      };
    }
  }
}
