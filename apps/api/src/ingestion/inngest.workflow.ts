import { v4 as uuidv4 } from "uuid";
import axios from "axios";
import { inngest } from "../common/inngest.client";
import { PrismaClient } from "@prisma/client";
import { StorageService } from "../common/storage.service";

const prisma = new PrismaClient();
const storage = new StorageService();

function extractMetadataAndText(source: string, payload: any): {
  externalId: string;
  timestamp: string;
  metadata: Record<string, any>;
  unstructured_content: string;
} {
  let externalId = "";
  let timestamp = new Date().toISOString();
  let companyName = "";
  let valueEstimate = 0;
  let status = "";
  let unstructured_content = "";

  if (source === "salesforce") {
    externalId = payload.Id || payload.id || "";
    timestamp = payload.CloseDate || payload.CreatedDate || new Date().toISOString();
    companyName = payload.Company || payload.Name || "";
    valueEstimate = payload.Amount ? parseFloat(payload.Amount) : 0;
    status = payload.Status || payload.StageName || "";
    unstructured_content = payload.Description || payload.Name || "";
  } else if (source === "hubspot") {
    externalId = payload.hs_object_id || payload.id || "";
    timestamp = payload.createdate || payload.closedate || new Date().toISOString();
    companyName = payload.dealname || payload.company || "";
    valueEstimate = payload.amount ? parseFloat(payload.amount) : 0;
    status = payload.dealstage || payload.hs_pipeline_stage || "";
    unstructured_content = payload.description || payload.dealname || "";
  } else if (source === "sales-record") {
    externalId = payload.externalId || "";
    timestamp = payload.recordDate || new Date().toISOString();
    companyName = payload.product || payload.channel || "";
    valueEstimate = payload.totalValue ? parseFloat(payload.totalValue) : 0;
    status = payload.channel || "";
    unstructured_content = `Sales record for product "${payload.product || "N/A"}" sold via channel "${payload.channel || "N/A"}" with total value ${payload.totalValue}.`;
  } else if (source === "hiring" || source.startsWith("hiring-") || payload.fullName) {
    externalId = payload.externalId || "";
    timestamp = payload.appliedAt || payload.createdAt || new Date().toISOString();
    companyName = payload.fullName || "";
    valueEstimate = 0;
    status = payload.stage || "";
    unstructured_content = `Applicant "${payload.fullName || "N/A"}" (Email: ${payload.email || "N/A"}) applied via source "${payload.source || source}" and is currently in stage "${payload.stage || "applied"}".`;
  } else {
    externalId = payload.externalId || payload.id || payload.Id || "";
    timestamp = payload.timestamp || payload.createdAt || new Date().toISOString();
    companyName = payload.companyName || payload.name || "";
    valueEstimate = payload.value ? parseFloat(payload.value) : 0;
    status = payload.status || "";
    
    const candidates = ["description", "content", "body", "text", "comment", "message", "notes"];
    for (const key of candidates) {
      if (payload[key] && typeof payload[key] === "string") {
        unstructured_content = payload[key];
        break;
      }
    }
    if (!unstructured_content) {
      unstructured_content = payload.name || JSON.stringify(payload);
    }
  }

  return {
    externalId,
    timestamp,
    metadata: {
      companyName,
      valueEstimate,
      status,
    },
    unstructured_content,
  };
}

export const cleanPipelineWorkflow = inngest.createFunction(
  { id: "clean-data-pipeline", name: "Data Cleaning & Context Optimization Pipeline" },
  { event: "ingest.raw" },
  async ({ event, step }) => {
    const { tenantId, source, storagePath, hash } = event.data;

    const rawContent = await step.run("retrieve-bronze-payload", async () => {
      return await storage.readBlob(storagePath);
    });

    const payload = JSON.parse(rawContent);

    const canonicalEnvelope = (await step.run("harmonize-schema", async () => {
      const parsed = extractMetadataAndText(source, payload);
      return {
        tenantId,
        source,
        externalId: parsed.externalId || `hash_${hash}`,
        timestamp: parsed.timestamp,
        metadata: {
          ...parsed.metadata,
          rawPayloadHash: hash,
        },
        unstructured_content: parsed.unstructured_content,
      };
    })) as {
      tenantId: string;
      source: string;
      externalId: string;
      timestamp: string;
      metadata: Record<string, any> & { rawPayloadHash: string };
      unstructured_content: string;
    };

    const mlResult = await step.run("clean-and-optimize-text", async () => {
      const mlServiceUrl = (process.env.ML_SERVICE_URL || "http://localhost:8000").replace(/\/+$/, "");
      const mlApiKey = process.env.ML_SERVICE_API_KEY?.trim();
      const headers = mlApiKey ? { "X-API-Key": mlApiKey } : {};

      try {
        const response = await axios.post(`${mlServiceUrl}/clean`, {
          unstructured_content: canonicalEnvelope.unstructured_content,
          source: canonicalEnvelope.source,
          category: canonicalEnvelope.metadata.status || "general",
        }, {
          headers,
          timeout: 25000 
        });
        return response.data;
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        console.error(`ML clean endpoint failed: ${errorMsg}. Falling back to basic typescript cleaning.`);
        
        let fallbackText = canonicalEnvelope.unstructured_content
          .replace(/<[^>]*>/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        
        const mockEmbedding = new Array(384).fill(0);
        return {
          cleanedContent: `# [Domain: ${canonicalEnvelope.source.toUpperCase()}]\n## [Context: ${canonicalEnvelope.metadata.status || "GENERAL"}]\n\n${fallbackText}`,
          embedding: mockEmbedding,
          category: canonicalEnvelope.metadata.status || "general",
        };
      }
    });

    await step.run("save-gold-layer", async () => {
      await prisma.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS vector;`).catch((err) => {
        console.warn(`Could not verify vector extension: ${err.message}. Assuming enabled or handled.`);
      });

      const recordId = uuidv4();
      const metadataJson = JSON.stringify(canonicalEnvelope.metadata);
      const embeddingStr = `[${mlResult.embedding.join(",")}]`;

      await prisma.$executeRaw`
        INSERT INTO "CleanedContext" ("id", "tenantId", "source", "externalId", "canonicalMetadata", "cleanedContent", "embedding", "updatedAt")
        VALUES (${recordId}, ${tenantId}, ${source}, ${canonicalEnvelope.externalId}, ${metadataJson}::jsonb, ${mlResult.cleanedContent}, ${embeddingStr}::vector, NOW())
        ON CONFLICT ("tenantId", "source", "externalId") DO UPDATE
        SET "canonicalMetadata" = EXCLUDED."canonicalMetadata",
            "cleanedContent" = EXCLUDED."cleanedContent",
            "embedding" = EXCLUDED."embedding",
            "updatedAt" = NOW()
      `;

      return { success: true, recordId };
    });

    return {
      status: "completed",
      hash,
      externalId: canonicalEnvelope.externalId,
    };
  }
);
