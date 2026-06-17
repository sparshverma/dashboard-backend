import { Injectable, Logger, OnApplicationShutdown } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { randomUUID } from "node:crypto";

type AuditLogInput = {
  tenantId: string;
  actorEmail?: string;
  action: string;
  resource: string;
  outcome: "success" | "failure";
  details?: string;
};

@Injectable()
export class AuditService implements OnApplicationShutdown {
  private readonly logger = new Logger(AuditService.name);
  private queue: AuditLogInput[] = [];
  private flushTimer: NodeJS.Timeout | null = null;
  private readonly batchSizeThreshold = 50;
  private readonly flushIntervalMs = 1000;

  constructor(private readonly prisma: PrismaService) {}

  async log(input: AuditLogInput) {
    // Push to memory queue and immediately return to unblock caller
    this.queue.push(input);

    if (this.queue.length >= this.batchSizeThreshold) {
      this.flushQueue();
    } else if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushQueue();
      }, this.flushIntervalMs);
    }
  }

  private flushQueue() {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }

    if (this.queue.length === 0) return;

    const batch = this.queue.splice(0, this.queue.length);

    // Run creation in the background
    this.prisma.auditLog.createMany({
      data: batch.map((item) => ({
        id: randomUUID(),
        tenantId: item.tenantId,
        actorEmail: item.actorEmail ?? null,
        action: item.action,
        resource: item.resource,
        outcome: item.outcome,
        details: item.details ?? null,
        createdAt: new Date(),
      })),
    }).catch((error) => {
      this.logger.warn(`Failed to persist batched audit logs: ${(error as Error).message}`);
    });
  }

  // Handle application shutdown to ensure no pending logs are lost
  async onApplicationShutdown(signal?: string) {
    this.logger.log(`Application shutting down (signal: ${signal}). Flushing audit queue...`);
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }

    if (this.queue.length > 0) {
      const batch = this.queue.splice(0, this.queue.length);
      try {
        await this.prisma.auditLog.createMany({
          data: batch.map((item) => ({
            id: randomUUID(),
            tenantId: item.tenantId,
            actorEmail: item.actorEmail ?? null,
            action: item.action,
            resource: item.resource,
            outcome: item.outcome,
            details: item.details ?? null,
            createdAt: new Date(),
          })),
        });
        this.logger.log(`Successfully flushed ${batch.length} audit logs during shutdown.`);
      } catch (error) {
        this.logger.error(`Failed to flush audit logs during shutdown: ${(error as Error).message}`);
      }
    }
  }
}
