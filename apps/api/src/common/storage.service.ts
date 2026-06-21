import { Injectable, Logger } from "@nestjs/common";
import * as fs from "node:fs/promises";
import * as path from "node:path";

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly localStorageDir = path.join(process.cwd(), "storage", "bronze-ingest-vault");

  constructor() {
    // Ensure local storage directory exists for fallback
    fs.mkdir(this.localStorageDir, { recursive: true }).catch((err) => {
      this.logger.error(`Failed to create local storage directory: ${err.message}`);
    });
  }

  async uploadBlob(filePath: string, content: string): Promise<string> {
    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_KEY || process.env.SUPABASE_ANON_KEY;

    if (supabaseUrl && supabaseKey && process.env.NODE_ENV === "production") {
      try {
        const bucketName = "bronze-ingest-vault";
        const uploadUrl = `${supabaseUrl}/storage/v1/object/${bucketName}/${filePath}`;
        
        const response = await fetch(uploadUrl, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${supabaseKey}`,
            "Content-Type": "application/json",
            "x-upsert": "true"
          },
          body: content
        });

        if (!response.ok) {
          throw new Error(`Supabase Storage responded with ${response.status}: ${await response.text()}`);
        }

        this.logger.log(`Uploaded raw payload blob to Supabase Storage: ${filePath}`);
        return `supabase://${bucketName}/${filePath}`;
      } catch (err) {
        this.logger.warn(`Failed to upload to Supabase Storage: ${err instanceof Error ? err.message : String(err)}. Falling back to local storage.`);
      }
    }

    // Local file storage fallback
    const fullPath = path.join(this.localStorageDir, filePath);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content, "utf8");
    this.logger.log(`Saved raw payload blob to local storage fallback: ${fullPath}`);
    return `local://${filePath}`;
  }

  async readBlob(storagePath: string): Promise<string> {
    if (storagePath.startsWith("supabase://")) {
      const filePath = storagePath.replace("supabase://bronze-ingest-vault/", "");
      const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
      const supabaseKey = process.env.SUPABASE_KEY || process.env.SUPABASE_ANON_KEY;

      if (!supabaseUrl || !supabaseKey) {
        throw new Error("Supabase credentials not configured for reading blob.");
      }

      const downloadUrl = `${supabaseUrl}/storage/v1/object/authenticated/bronze-ingest-vault/${filePath}`;
      const response = await fetch(downloadUrl, {
        method: "GET",
        headers: {
          "Authorization": `Bearer ${supabaseKey}`
        }
      });

      if (!response.ok) {
        throw new Error(`Failed to download from Supabase Storage: ${response.statusText}`);
      }

      return response.text();
    }

    // Local file fallback
    const filePath = storagePath.replace("local://", "");
    const fullPath = path.join(this.localStorageDir, filePath);
    return fs.readFile(fullPath, "utf8");
  }
}
