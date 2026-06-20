import { Injectable, BadRequestException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import {
  GoogleSheetsSalesConnector,
  HubspotSalesConnector,
  SalesforceSalesConnector,
  SalesSourceConnector,
} from "./sales-connectors";

@Injectable()
export class SalesConnectorFactory {
  constructor(
    private readonly prisma: PrismaService,
    private readonly googleSheets: GoogleSheetsSalesConnector,
    private readonly hubspot: HubspotSalesConnector,
    private readonly salesforce: SalesforceSalesConnector,
  ) {}

  async getConnectorForTenant(tenantId: string): Promise<SalesSourceConnector> {
    const session = await this.prisma.onboardingSession.findUnique({
      where: { tenantId },
      select: { answers: true },
    });

    const answers = session?.answers as any;
    const salesStep = answers?.["sales-required"];
    const source = salesStep?.source || "google-sheets";

    switch (source) {
      case "google-sheets":
        return this.googleSheets;
      case "hubspot":
        return this.hubspot;
      case "salesforce":
        return this.salesforce;
      default:
        throw new BadRequestException(`Unsupported sales integration source: ${source}`);
    }
  }
}
