import { Injectable, Logger } from "@nestjs/common";
import { AnalyticsService as SharedAnalyticsService } from "../common/analytics.service";
import { AnalyticsService as DashboardAnalyticsService } from "../analytics/analytics.service";

type PluginScope = "sales" | "hiring" | "both";

type ProvisioningStatus = "succeeded" | "failed" | "skipped" | "pending";
const PROVISIONING_TIMEOUT_MS = 8000;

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

  constructor(
    private readonly analytics: SharedAnalyticsService,
    private readonly dashboardAnalytics: DashboardAnalyticsService,
  ) {}

  /**
   * Provision Analytics for Onboarding
   * 
   * Guided by the Pipeline Analyst agent:
   * "Performance is a feature, but accuracy is the foundation."
   * 
   * Parallelizes ingestion to reduce user wait time during onboarding completion.
   */
  async provision(tenantId: string, pluginScope: PluginScope): Promise<OnboardingProvisioningResult> {
    const result: OnboardingProvisioningResult = {
      sales: { status: "skipped" },
      hiring: { status: "skipped" },
    };

    const tasks: Promise<void>[] = [];

    if (pluginScope === "sales" || pluginScope === "both") {
      tasks.push(
        (async () => {
          try {
            const sales = await this.analytics.refreshSalesAggregates(tenantId);
            result.sales = {
              status: sales.sync?.ok === false ? "failed" : "succeeded",
              refreshed: sales.refreshed,
              imported: (sales.sync?.syncedCount ?? 0) + (sales.recordSync?.syncedCount ?? 0),
              sourceKey: sales.sync?.sourceKey,
              message: sales.sync?.message || sales.recordSync?.message,
              errorCode: sales.sync?.errorCode || sales.recordSync?.errorCode,
            };
          } catch (error) {
            result.sales = {
              status: "failed",
              message: error instanceof Error ? error.message : "Sales provisioning failed.",
            };
            this.logger.warn(`Sales provisioning failed for tenant ${tenantId}: ${result.sales.message}`);
          }
        })(),
      );
    }

    if (pluginScope === "hiring" || pluginScope === "both") {
      tasks.push(
        (async () => {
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
        })(),
      );
    }

    const completedWithinBudget = await Promise.race([
      Promise.all(tasks).then(() => true),
      new Promise<boolean>((resolve) => {
        setTimeout(() => {
          this.logger.warn(
            `Provisioning timeout (${PROVISIONING_TIMEOUT_MS}ms) hit for tenant ${tenantId}, continuing the sync flow in the background.`,
          );
          resolve(false);
        }, PROVISIONING_TIMEOUT_MS);
      }),
    ]);

    if (!completedWithinBudget) {
      if ((pluginScope === "sales" || pluginScope === "both") && result.sales.status === "skipped") {
        result.sales = {
          status: "pending",
          message: "Sales provisioning is still running in the background.",
        };
      }

      if ((pluginScope === "hiring" || pluginScope === "both") && result.hiring.status === "skipped") {
        result.hiring = {
          status: "pending",
          message: "Hiring provisioning is still running in the background.",
        };
      }
    }

    // Warm the dashboard analysis cache only after the initial sales provisioning step settles.
    if (
      (pluginScope === "sales" || pluginScope === "both") &&
      result.sales.status !== "pending"
    ) {
      this.dashboardAnalytics.refreshDashboardAnalysis(tenantId).catch(error => {
        this.logger.warn(
          `Dashboard analysis warm-up failed for tenant ${tenantId}: ${error instanceof Error ? error.message : "unknown error"}`,
        );
      });
    }

    this.logger.log(
      `Provisioning summary for tenant ${tenantId}. Sales: ${result.sales.status}, Hiring: ${result.hiring.status}`,
    );

    return result;
  }
}
