import { Injectable, Logger } from "@nestjs/common";
import * as crypto from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";

type IngestionItem = Record<string, unknown> & { externalId: string };

export type IngestionResult = {
  jobId: string;
  status: string;
  totalItems: number;
  processed: number;
  failed: number;
  duplicates: number;
};

@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name);
  private static readonly MAX_ATTEMPTS = 3;
  private static readonly BACKOFF_BASE_MS = 1000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Submit an ingestion job with queue semantics:
   * retry/backoff on transient failures, dedup via content hash, dead-letter on max retries.
   */
  async submit(
    tenantId: string,
    plugin: string,
    items: IngestionItem[],
    upsertFn: (tenantId: string, item: IngestionItem) => Promise<void>,
    postIngestFn?: (tenantId: string, item: IngestionItem) => Promise<void>,
  ): Promise<IngestionResult> {
    const job = await this.prisma.ingestionJob.create({
      data: {
        tenantId,
        plugin,
        status: "running",
        totalItems: items.length,
        startedAt: new Date(),
        maxAttempts: IngestionService.MAX_ATTEMPTS,
      },
    });

    // Execute the processing loop asynchronously in the background
    this.processJobBackground(job.id, tenantId, plugin, items, upsertFn, postIngestFn).catch((err) => {
      this.logger.error(`Error during background ingestion job ${job.id}: ${err instanceof Error ? err.message : String(err)}`);
    });

    return {
      jobId: job.id,
      status: "running",
      totalItems: items.length,
      processed: 0,
      failed: 0,
      duplicates: 0,
    };
  }

  private async processJobBackground(
    jobId: string,
    tenantId: string,
    plugin: string,
    items: IngestionItem[],
    upsertFn: (tenantId: string, item: IngestionItem) => Promise<void>,
    postIngestFn?: (tenantId: string, item: IngestionItem) => Promise<void>,
  ): Promise<void> {
    let processed = 0;
    let failed = 0;
    let duplicates = 0;

    for (const item of items) {
      const hash = this.hashRecord(item);

      // Dedup: skip already-ingested records
      const existing = await this.prisma.ingestionDedup.findUnique({
        where: { tenantId_plugin_recordHash: { tenantId, plugin, recordHash: hash } },
      });
      if (existing) {
        duplicates++;
        continue;
      }

      // Retry with exponential backoff
      let success = false;
      let lastError: string | undefined;

      for (let attempt = 1; attempt <= IngestionService.MAX_ATTEMPTS; attempt++) {
        try {
          await upsertFn(tenantId, item);
          success = true;

          await this.prisma.ingestionDedup.create({
            data: { tenantId, plugin, recordHash: hash, externalId: item.externalId },
          }).catch(() => { /* ignore duplicate constraint race */ });

          if (postIngestFn) {
            await postIngestFn(tenantId, item).catch((err) => {
              this.logger.warn(`Post-ingest callback failed for ${item.externalId}: ${err instanceof Error ? err.message : String(err)}`);
            });
          }

          break;
        } catch (err) {
          lastError = err instanceof Error ? err.message : "Unknown error";
          this.logger.warn(`Ingestion attempt ${attempt}/${IngestionService.MAX_ATTEMPTS} failed for ${item.externalId}: ${lastError}`);
          if (attempt < IngestionService.MAX_ATTEMPTS) {
            await this.delay(IngestionService.BACKOFF_BASE_MS * Math.pow(2, attempt - 1));
          }
        }
      }

      if (success) {
        processed++;
      } else {
        failed++;
        this.logger.error(`Dead-letter: item ${item.externalId} in job ${jobId} after max retries: ${lastError}`);
      }
    }

    const finalStatus = failed > 0 ? (processed > 0 ? "partial" : "failed") : "completed";

    await this.prisma.ingestionJob.update({
      where: { id: jobId },
      data: {
        status: finalStatus,
        processed,
        failed,
        duplicates,
        completedAt: new Date(),
        errorMessage: failed > 0 ? `${failed} items failed after max retries (dead-lettered)` : null,
      },
    });

    await this.audit.log({
      tenantId,
      action: `ingestion.${plugin}.${finalStatus}`,
      resource: "ingestion",
      outcome: failed > 0 ? "failure" : "success",
      details: `job=${jobId} total=${items.length} processed=${processed} failed=${failed} dupes=${duplicates}`,
    });
  }

  /**
   * Log an isolated sync error (e.g. config issue, auth error) when no items are processed.
   * This ensures we have a footprint of the failure per plugin.
   */
  async logSyncError(tenantId: string, plugin: string, errorCode: string, message: string): Promise<void> {
    await this.prisma.ingestionJob.create({
      data: {
        tenantId,
        plugin,
        status: "failed",
        totalItems: 0,
        processed: 0,
        failed: 0,
        startedAt: new Date(),
        completedAt: new Date(), // It essentially aborted immediately
        maxAttempts: 1,
        errorMessage: `${errorCode}|${message}`,
      },
    });

    await this.audit.log({
      tenantId,
      action: `ingestion.${plugin}.failed`,
      resource: "ingestion",
      outcome: "failure",
      details: `${errorCode} - ${message}`,
    });
  }

  /**
   * Log an isolated sync success when items were processed completely outside the queue (e.g. native prisma inserts point to point).
   * This ensures we have a footprint of the success per plugin.
   */
  async logSyncSuccess(tenantId: string, plugin: string, importedCount: number): Promise<void> {
    await this.prisma.ingestionJob.create({
      data: {
        tenantId,
        plugin,
        status: "completed",
        totalItems: importedCount,
        processed: importedCount,
        failed: 0,
        startedAt: new Date(),
        completedAt: new Date(), 
        maxAttempts: 1,
      },
    });

    await this.audit.log({
      tenantId,
      action: `ingestion.${plugin}.success`,
      resource: "ingestion",
      outcome: "success",
      details: `processed=${importedCount}`,
    });
  }

  async getJobs(tenantId: string, plugin?: string) {
    return this.prisma.ingestionJob.findMany({
      where: { tenantId, ...(plugin ? { plugin } : {}) },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  }

  async getJobStats(tenantId: string) {
    const jobs = await this.prisma.ingestionJob.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    return {
      totalJobs: jobs.length,
      completed: jobs.filter((j) => j.status === "completed").length,
      failed: jobs.filter((j) => j.status === "failed").length,
      partial: jobs.filter((j) => j.status === "partial").length,
      running: jobs.filter((j) => j.status === "running" || j.status === "pending").length,
      totalProcessed: jobs.reduce((s, j) => s + j.processed, 0),
      totalFailed: jobs.reduce((s, j) => s + j.failed, 0),
      totalDuplicates: jobs.reduce((s, j) => s + j.duplicates, 0),
    };
  }

  private hashRecord(item: IngestionItem): string {
    const content = JSON.stringify(item, Object.keys(item).sort());
    return crypto.createHash("sha256").update(content).digest("hex").slice(0, 32);
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
