import * as fs from "fs";
import { google } from "googleapis";

type GoogleIssueFactory<T extends Error> = (message: string) => T;

const GOOGLE_SHEETS_READONLY_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";

type GoogleAuthOptions = NonNullable<ConstructorParameters<typeof google.auth.GoogleAuth>[0]>;
type GoogleAuthCredentials = Exclude<GoogleAuthOptions["credentials"], undefined>;

function stripMatchingQuotes(value: string) {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === "\"" && last === "\"") || (first === "'" && last === "'")) {
      return trimmed.slice(1, -1).trim();
    }
  }

  return trimmed;
}

function looksLikeJson(value: string) {
  const normalized = stripMatchingQuotes(value);
  return normalized.startsWith("{") || normalized.startsWith("[");
}

function normalizeCredentialText(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) {
    return trimmed;
  }

  const candidates = [trimmed, stripMatchingQuotes(trimmed)];

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return fs.readFileSync(candidate, "utf8");
    }
  }

  return trimmed;
}

function parseCredentialRecord<T extends Error>(
  value: unknown,
  invalidIssue: GoogleIssueFactory<T>,
  depth = 0,
): Record<string, unknown> {
  if (typeof value === "string" && depth < 2) {
    const normalized = normalizeCredentialText(value);
    if (!normalized) {
      throw invalidIssue("GOOGLE_SERVICE_ACCOUNT_JSON is empty.");
    }

    const candidates = new Set<string>([
      normalized,
      stripMatchingQuotes(normalized),
      normalized.replace(/\\n/g, "\n"),
      stripMatchingQuotes(normalized).replace(/\\n/g, "\n"),
      normalized.replace(/\\"/g, "\""),
      stripMatchingQuotes(normalized).replace(/\\"/g, "\""),
      normalized.replace(/\\"/g, "\"").replace(/\\n/g, "\n"),
      stripMatchingQuotes(normalized).replace(/\\"/g, "\"").replace(/\\n/g, "\n"),
    ]);

    if (!looksLikeJson(normalized)) {
      try {
        const decoded = Buffer.from(stripMatchingQuotes(normalized), "base64").toString("utf8").trim();
        if (decoded) {
          candidates.add(decoded);
          candidates.add(stripMatchingQuotes(decoded));
          candidates.add(decoded.replace(/\\n/g, "\n"));
          candidates.add(stripMatchingQuotes(decoded).replace(/\\n/g, "\n"));
        }
      } catch {
        // Ignore base64 decode failures and continue through normal parse attempts.
      }
    }

    for (const candidate of candidates) {
      if (!candidate) {
        continue;
      }

      try {
        return parseCredentialRecord(JSON.parse(candidate), invalidIssue, depth + 1);
      } catch {
        // Keep trying alternate encodings.
      }
    }

    throw invalidIssue(
      "GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON. Provide raw JSON, a JSON string, base64-encoded JSON, or a readable file path.",
    );
  }

  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalidIssue("GOOGLE_SERVICE_ACCOUNT_JSON must resolve to a JSON object.");
  }

  return value as Record<string, unknown>;
}

export function isGoogleServiceAccountConfigured(serviceAccountRaw: string | undefined): boolean {
  const trimmed = (serviceAccountRaw || "").trim();
  const stripped = stripMatchingQuotes(trimmed);
  if (!stripped || stripped === "null" || stripped === "undefined") {
    return false;
  }

  // Check if it is an existing file path
  try {
    if (fs.existsSync(stripped)) {
      return true;
    }
  } catch {
    // Ignore fs check errors
  }

  // Check if it starts with a JSON object format
  if (stripped.startsWith("{")) {
    try {
      JSON.parse(stripped);
      return true;
    } catch {
      return false;
    }
  }

  // Check if it is base64-encoded JSON
  try {
    const decoded = Buffer.from(stripped, "base64").toString("utf8").trim();
    if (decoded.startsWith("{")) {
      JSON.parse(decoded);
      return true;
    }
  } catch {
    // Ignore base64/JSON parsing failures
  }

  return false;
}

export async function createGoogleSheetsClient<T extends Error>(
  serviceAccountRaw: string | undefined,
  invalidIssue: GoogleIssueFactory<T>,
  adcIssue: GoogleIssueFactory<T>,
) {
  if (isGoogleServiceAccountConfigured(serviceAccountRaw)) {
    const parsed = parseCredentialRecord(serviceAccountRaw, invalidIssue);
    const clientEmail = typeof parsed.client_email === "string" ? parsed.client_email : undefined;
    const privateKey = typeof parsed.private_key === "string" ? parsed.private_key : undefined;

    if (clientEmail && privateKey) {
      const auth = new google.auth.JWT(clientEmail, undefined, privateKey, [GOOGLE_SHEETS_READONLY_SCOPE]);
      return google.sheets({ version: "v4", auth });
    }

    try {
      const auth = new google.auth.GoogleAuth({
        credentials: parsed as GoogleAuthCredentials,
        scopes: [GOOGLE_SHEETS_READONLY_SCOPE],
      });
      await auth.getClient();
      return google.sheets({ version: "v4", auth });
    } catch {
      throw invalidIssue(
        "GOOGLE_SERVICE_ACCOUNT_JSON is present but could not be used for Google authentication. For WIF, supply valid external_account JSON or a readable path to it.",
      );
    }
  }

  try {
    const auth = new google.auth.GoogleAuth({ scopes: [GOOGLE_SHEETS_READONLY_SCOPE] });
    await auth.getClient();
    return google.sheets({ version: "v4", auth });
  } catch {
    throw adcIssue(
      "ADC authentication failed. Configure a valid Google credential JSON, a readable credential file path, or GOOGLE_APPLICATION_CREDENTIALS.",
    );
  }
}
