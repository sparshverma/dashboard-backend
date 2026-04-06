import { Injectable, Logger } from "@nestjs/common";
import { GoogleSheetsSalesConnector } from "./sales-connectors";

@Injectable()
export class SalesSyncService {
  private readonly logger = new Logger(SalesSyncService.name);

  constructor(private readonly googleSheetsConnector: GoogleSheetsSalesConnector) {}

  async refreshConfiguredSalesSource(tenantId: string): Promise<number> {
    const syncedCount = await this.googleSheetsConnector.refresh(tenantId);

    if (syncedCount > 0) {
      this.logger.log(`Synced ${syncedCount} sales leads for tenant ${tenantId} from ${this.googleSheetsConnector.sourceKey}`);
    }

    return syncedCount;
  }
}