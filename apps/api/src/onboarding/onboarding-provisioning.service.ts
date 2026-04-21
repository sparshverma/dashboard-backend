import { Injectable, Logger } from "@nestjs/common";
import { AnalyticsService as SharedAnalyticsService } from "../common/analytics.service";

type PluginScope = "sales" | "hiring" | "both";

type ProvisioningStatus = "succeeded" | "failed" | "skipped";

export type OnboardingProvisioningStepResult = {
  status: ProvisioningStatus;
  refreshed?: number;
  imported?: number;
  sourceKey?: string;
  message?: string;
  errorCode?: string;
};

export type OnboardingProvisioningResult = {
  sales: OnboardingProvisioningStepResult;
  hiring: OnboardingProvisioningStepResult;
};

@Injectable()
export class OnboardingProvisioningService {
  private readonly logger = new Logger(OnboardingProvisioningService.name);

  constructor(private readonly analytics: SharedAnalyticsService) {}

  async provision(tenantId: string, pluginScope: PluginScope): Promise<OnboardingProvisioningResult> {
    const result: OnboardingProvisioningResult = {
      sales: { status: "skipped" },
      hiring: { status: "skipped" },
    };

    if (pluginScope === "sales" || pluginScope === "both") {
      try {
        const sales = await this.analytics.refreshSalesAggregates(tenantId);
        result.sales = {
          status: sales.sync?.ok === false ? "failed" : "succeeded",
          refreshed: sales.refreshed,
          imported: sales.sync?.syncedCount ?? 0,
          sourceKey: sales.sync?.sourceKey,
          message: sales.sync?.message,
          errorCode: sales.sync?.errorCode,
        };
      } catch (error) {
        result.sales = {
          status: "failed",
          message: error instanceof Error ? error.message : "Sales provisioning failed.",
        };
        this.logger.warn(`Sales provisioning failed for tenant ${tenantId}: ${result.sales.message}`);
      }
    }

    if (pluginScope === "hiring" || pluginScope === "both") {
      try {
        const hiring = await this.analytics.refreshHiringAggregates(tenantId);
        result.hiring = {
          status: hiring.sync?.ok === false ? "failed" : "succeeded",
          refreshed: hiring.refreshed,
          imported: hiring.imported,
          sourceKey: hiring.sourceKey || undefined,
          message: hiring.sync?.ok === false ? hiring.sync.message : undefined,
          errorCode: hiring.sync?.ok === false ? hiring.sync.errorCode : undefined,
        };
      } catch (error) {
        result.hiring = {
          status: "failed",
          message: error instanceof Error ? error.message : "Hiring provisioning failed.",
        };
        this.logger.warn(`Hiring provisioning failed for tenant ${tenantId}: ${result.hiring.message}`);
      }
    }

    return result;
  }
}
