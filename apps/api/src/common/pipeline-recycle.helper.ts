import { StorageService } from "./storage.service";
import { inngest } from "./inngest.client";
import * as crypto from "node:crypto";

const storage = new StorageService();

/**
 * Recycles a single record through the Medallion Data Ingestion and Cleaning Pipeline.
 * Uploads the raw record as a JSON blob to Bronze storage and dispatches an Inngest event.
 */
export async function recycleThroughPipeline(tenantId: string, source: string, record: any): Promise<void> {
  try {
    const serializedPayload = JSON.stringify(record, Object.keys(record).sort());
    const hash = crypto.createHash("sha256").update(serializedPayload).digest("hex");

    const now = new Date();
    const year = now.getFullYear();
    const month = (now.getMonth() + 1).toString().padStart(2, "0");
    const day = now.getDate().toString().padStart(2, "0");
    const safeSource = source.replace(/[<>:"/\\|?*]/g, "_");
    const storagePath = `raw_ingestion_log/${tenantId}/${safeSource}/${year}/${month}/${day}/${hash}.json`;

    // Persist raw state (Bronze Tier)
    const savedPath = await storage.uploadBlob(storagePath, serializedPayload);

    // Trigger Inngest data cleaning workflow (Silver/Gold layers)
    await inngest.send({
      name: "ingest.raw",
      data: {
        tenantId,
        source,
        storagePath: savedPath,
        hash,
      },
    });
  } catch (err) {
    console.error(`Failed to recycle record for tenant ${tenantId} via ${source}:`, err);
  }
}
