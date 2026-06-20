import * as crypto from "node:crypto";

const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || "temporary-encryption-key-32-bytes!!"; // Must be 32 bytes
const IV_LENGTH = 12; // Standard for AES-GCM

export function encrypt(text: string): string {
  let key = Buffer.from(ENCRYPTION_KEY);
  if (key.length < 32) {
    key = Buffer.concat([key, Buffer.alloc(32 - key.length)]);
  } else if (key.length > 32) {
    key = key.subarray(0, 32);
  }

  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  
  let encrypted = cipher.update(text, "utf8", "hex");
  encrypted += cipher.final("hex");
  
  const authTag = cipher.getAuthTag().toString("hex");
  
  return `${iv.toString("hex")}:${authTag}:${encrypted}`;
}

export function decrypt(encryptedText: string): string {
  const parts = encryptedText.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted text format");
  }

  const iv = Buffer.from(parts[0], "hex");
  const authTag = Buffer.from(parts[1], "hex");
  const encrypted = parts[2];

  let key = Buffer.from(ENCRYPTION_KEY);
  if (key.length < 32) {
    key = Buffer.concat([key, Buffer.alloc(32 - key.length)]);
  } else if (key.length > 32) {
    key = key.subarray(0, 32);
  }

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  
  let decrypted = decipher.update(encrypted, "hex", "utf8");
  decrypted += decipher.final("utf8");
  
  return decrypted;
}
