import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { HiringService } from "../hiring/hiring.service";
import { AnalyticsCacheService } from "./analytics-cache.service";

type SchedulerTenantRecord = {
  tenantId: string;
  pluginScope: string | null;
  answers: unknown;
};

const DEFAULT_INTERVAL_MS = 15 * 60 * 1000;

@Injectable()
export class HiringSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HiringSchedulerService.name);
  private intervalHandle: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly hiring: HiringService,
    private readonly cache: AnalyticsCacheService,
  ) {}

  onModuleInit() {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      this.logger.warn("Hiring sync scheduler disabled because DATABASE_URL is missing");
      return;
    }

    const configuredInterval = Number(process.env.HIRING_SYNC_INTERVAL_MS || DEFAULT_INTERVAL_MS);
    const intervalMs = Number.isFinite(configuredInterval) && configuredInterval > 0 ? configuredInterval : DEFAULT_INTERVAL_MS;

    this.logger.log(`Hiring sync scheduler enabled with interval ${intervalMs}ms`);
    this.intervalHandle = setInterval(() => {
      void this.runScheduledSync().catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "Unknown scheduler error";
        this.logger.warn(`Scheduled hiring sync failed: ${message}`);
      });
    }, intervalMs);

    void this.runScheduledSync().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "Unknown scheduler error";
      this.logger.warn(`Initial scheduled hiring sync failed: ${message}`);
    });
  }

  onModuleDestroy() {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
  }

  async runScheduledSync() {
    if (this.running) {
      return { syncedTenants: 0, skipped: true };
    }

    this.running = true;

    try {
      const sessions = await this.prisma.onboardingSession.findMany({
        where: { status: "completed" },
        select: { tenantId: true, pluginScope: true, answers: true },
      }) as SchedulerTenantRecord[];

      let syncedTenants = 0;

      for (const session of sessions) {
        if (!this.isEligibleHiringTenant(session)) {
          continue;
        }

        try {
          await this.hiring.pullFromGoogleSheets(session.tenantId);
          this.cache.invalidatePrefix(`${session.tenantId}:hiring:`);
          syncedTenants++;
        } catch (error) {
          const message = error instanceof Error ? error.message : "Unknown scheduler error";
          this.logger.warn(`Scheduled hiring sync failed for tenant ${session.tenantId}: ${message}`);
        }
      }

      this.logger.log(`Scheduled hiring sync completed for ${syncedTenants} tenants`);
      return { syncedTenants, skipped: false };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown scheduler error";
      this.logger.warn(`Scheduled hiring sync skipped due to database/runtime issue: ${message}`);
      return { syncedTenants: 0, skipped: true };
    } finally {
      this.running = false;
    }
  }

  private isEligibleHiringTenant(session: SchedulerTenantRecord): boolean {
    if (!(session.pluginScope === "hiring" || session.pluginScope === "both")) {
      return false;
    }

    const answers = this.isObject(session.answers) ? session.answers : {};
    const hiringStep = this.isObject(answers["hiring-required"])
      ? (answers["hiring-required"] as Record<string, unknown>)
      : null;
    if (!hiringStep) {
      return false;
    }

    return String(hiringStep.source || "") === "google-sheets";
  }

  private isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
}
