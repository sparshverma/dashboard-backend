import { Controller, Post, Param, Body, Headers, Query, Res, BadRequestException, Logger } from "@nestjs/common";
import { Response } from "express";
import { Throttle } from "@nestjs/throttler";
import * as crypto from "node:crypto";
import { StorageService } from "../common/storage.service";
import { DedupService } from "../common/dedup.service";
import { inngest } from "../common/inngest.client";

@Controller("api/ingest")
export class IngestionGatewayController {
  private readonly logger = new Logger(IngestionGatewayController.name);

  constructor(
    private readonly storage: StorageService,
    private readonly dedup: DedupService,
  ) {}

  @Post("webhook/:source")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async handleWebhook(
    @Param("source") source: string,
    @Body() payload: any,
    @Headers("x-tenant-id") headerTenantId?: string,
    @Query("tenantId") queryTenantId?: string,
    @Res() res?: Response,
  ) {
    const tenantId = headerTenantId || queryTenantId;
    if (!tenantId) {
      throw new BadRequestException("Missing tenant identification (x-tenant-id header or tenantId query parameter).");
    }

    if (!payload || Object.keys(payload).length === 0) {
      throw new BadRequestException("Empty webhook payload.");
    }

    // Predictable serialization to compute stable hash
    const serializedPayload = JSON.stringify(payload, Object.keys(payload).sort());
    const hash = crypto.createHash("sha256").update(serializedPayload).digest("hex");

    const dedupKey = `ingest:${tenantId}:${source}:${hash}`;
    const isDuplicate = await this.dedup.isDuplicate(dedupKey);

    if (isDuplicate) {
      this.logger.warn(`Duplicate webhook received and dropped: tenantId=${tenantId}, source=${source}, hash=${hash}`);
      if (res) {
        return res.status(200).json({
          status: "ignored",
          message: "Duplicate payload detected. Skipped processing.",
          hash,
        });
      }
      return { status: "ignored", hash };
    }

    // Prepare Bronze storage details
    const now = new Date();
    const year = now.getFullYear();
    const month = (now.getMonth() + 1).toString().padStart(2, "0");
    const day = now.getDate().toString().padStart(2, "0");
    const storagePath = `raw_ingestion_log/${tenantId}/${source}/${year}/${month}/${day}/${hash}.json`;

    // Persist immutable raw state (Bronze Tier)
    let savedPath = "";
    try {
      savedPath = await this.storage.uploadBlob(storagePath, serializedPayload);
    } catch (err) {
      this.logger.error(`Failed to store Bronze raw payload: ${err instanceof Error ? err.message : String(err)}`);
      throw new Error("Internal storage failure. Webhook cannot be accepted.");
    }

    // Trigger asynchronous workflow engine (Inngest event dispatch)
    try {
      await inngest.send({
        name: "ingest.raw",
        data: {
          tenantId,
          source,
          storagePath: savedPath,
          hash,
        },
      });
      this.logger.log(`Dispatched ingest.raw event for tenantId=${tenantId}, source=${source}, hash=${hash}`);
    } catch (err) {
      this.logger.error(`Failed to dispatch Inngest event: ${err instanceof Error ? err.message : String(err)}`);
    }

    if (res) {
      return res.status(202).json({
        status: "accepted",
        message: "Webhook event received and queued.",
        jobId: hash,
      });
    }

    return { status: "accepted", jobId: hash };
  }
}
