import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private connected = false;

  async onModuleInit() {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      this.logger.warn("DATABASE_URL is missing; database-backed endpoints are disabled");
      return;
    }

    try {
      await this.$connect();
      this.connected = true;
    } catch (error) {
      if (process.env.NODE_ENV === "production") {
        throw error;
      }

      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Failed to connect to database during startup; continuing in degraded mode (${message})`);
    }
  }

  async onModuleDestroy() {
    if (!this.connected) {
      return;
    }

    await this.$disconnect();
  }
}
