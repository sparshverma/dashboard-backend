import { google } from "googleapis";
import type { PrismaService } from "../prisma/prisma.service";
import {
  type HiringApplicantRecord,
  type HiringStage,
  persistHiringApplicants,
} from "./hiring-csv-link";

export type HiringSyncIssueCode =
  | "GOOGLE_SHEETS_LINK_INVALID"
  | "GOOGLE_SERVICE_ACCOUNT_INVALID"
  | "GOOGLE_ADC_AUTH_FAILED"
  | "GOOGLE_SHEETS_PERMISSION_DENIED"
  | "GOOGLE_SHEETS_READ_FAILED"
  | "GOOGLE_SHEETS_EMPTY";

export class HiringSyncIssue extends Error {
  constructor(
    public readonly code: HiringSyncIssueCode,
    message: string,
  ) {
    super(message);
    this.name = "HiringSyncIssue";
  }
}

type HiringOnboardingAnswers = {
  "hiring-required"?: {
    source?: string;
    stage?: string;
    syncMode?: string;
    googleSheetsLink?: string;
  };
};

type HiringGoogleSheetsConfig = {
  googleSheetsLink: string;
  source: string;
  stage: HiringStage;
};

const GOOGLE_SHEETS_READONLY_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
const HIRING_STAGES = new Set<HiringStage>(["applied", "screening", "interview", "offer", "hired", "rejected"]);
const HIRING_HEADER_GROUPS = {
  source: ["source", "channel", "origin"],
  externalId: ["externalid", "id", "applicantid", "candidateid", "jobid"],
  fullName: ["fullname", "name", "candidate", "candidatename", "applicant", "applicantname"],
  email: ["email", "candidateemail", "applicantemail", "contactemail"],
  stage: ["stage", "status", "applicationstage", "pipeline"],
} as const;

type HeaderSelection = {
  headerMap: Map<string, number>;
  headerRowIndex: number;
  hasHeaders: boolean;
};

export async function getConfiguredHiringGoogleSheets(prisma: PrismaService, tenantId: string): Promise<HiringGoogleSheetsConfig | null> {
  const session = await prisma.onboardingSession.findUnique({
    where: { tenantId },
    select: { answers: true },
  });

  const answers = session?.answers as HiringOnboardingAnswers | null | undefined;
  const hiringStep = answers?.["hiring-required"];

  if (!hiringStep || String(hiringStep.source || "").trim().toLowerCase() !== "google-sheets") {
    return null;
  }

  const googleSheetsLink = String(hiringStep.googleSheetsLink || "").trim();
  if (!googleSheetsLink) {
    return null;
  }

  const source = String(hiringStep.source || "google-sheets").trim() || "google-sheets";
  const stage = normalizeHiringStage(String(hiringStep.stage || "applied"));

  return { googleSheetsLink, source, stage };
}

export async function syncHiringApplicantsFromConfiguredGoogleSheet(prisma: PrismaService, tenantId: string): Promise<number> {
  const configured = await getConfiguredHiringGoogleSheets(prisma, tenantId);
  if (!configured) {
    return 0;
  }

  const applicants = await loadHiringApplicantsFromGoogleSheet(configured.googleSheetsLink, {
    source: configured.source,
    stage: configured.stage,
  });

  if (applicants.length === 0) {
    return 0;
  }

  await persistHiringApplicants(prisma, tenantId, applicants);
  return applicants.length;
}

export async function loadHiringApplicantsFromGoogleSheet(
  link: string,
  defaults: { source: string; stage: HiringStage },
): Promise<HiringApplicantRecord[]> {
  const spreadsheetId = extractSpreadsheetId(link);
  const serviceAccountRaw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;

  if (!spreadsheetId) {
    throw new HiringSyncIssue("GOOGLE_SHEETS_LINK_INVALID", "Hiring Google Sheets link is invalid.");
  }

  const sheets = await createSheetsClient(serviceAccountRaw);

  let rows: unknown[][] = [];
  try {
    const meta = await sheets.spreadsheets.get({ spreadsheetId });
    const sheetName = meta.data.sheets?.[0]?.properties?.title || "Sheet1";
    const response = await sheets.spreadsheets.values.get({ spreadsheetId, range: `${sheetName}!A:Z` });
    rows = (response.data.values || []) as unknown[][];
  } catch (error) {
    throw toHiringSyncIssue(error);
  }

  if (!rows.length) {
    throw new HiringSyncIssue("GOOGLE_SHEETS_EMPTY", "The configured hiring Google Sheet has no rows.");
  }

  const { headerMap, hasHeaders, headerRowIndex } = findHeaderSelection(rows);
  const dataRowStartIndex = hasHeaders ? headerRowIndex + 1 : 0;
  const dataRows = rows.slice(dataRowStartIndex);

  if (!dataRows.length) {
    throw new HiringSyncIssue("GOOGLE_SHEETS_EMPTY", "The configured hiring Google Sheet has no data rows after headers.");
  }

  return dataRows
    .map((row, index) => parseHiringRow(row, index, headerMap, hasHeaders, dataRowStartIndex, defaults))
    .filter((row): row is HiringApplicantRecord => row !== null);
}

function normalizeHeader(value: unknown): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function buildHeaderMap(row: unknown[] | undefined): Map<string, number> {
  const map = new Map<string, number>();
  if (!row) return map;

  row.forEach((value, index) => {
    const header = normalizeHeader(value);
    if (header && !map.has(header)) {
      map.set(header, index);
    }
  });

  return map;
}

function hasMappedHeader(headerMap: Map<string, number>, names: readonly string[]) {
  return names.some((name) => headerMap.has(name));
}

function scoreHeaderMap(headerMap: Map<string, number>) {
  let score = 0;
  if (hasMappedHeader(headerMap, HIRING_HEADER_GROUPS.email)) score += 3;
  if (hasMappedHeader(headerMap, HIRING_HEADER_GROUPS.fullName)) score += 2;
  if (hasMappedHeader(headerMap, HIRING_HEADER_GROUPS.externalId)) score += 2;
  if (hasMappedHeader(headerMap, HIRING_HEADER_GROUPS.stage)) score += 1;
  if (hasMappedHeader(headerMap, HIRING_HEADER_GROUPS.source)) score += 1;
  return score;
}

function findHeaderSelection(rows: unknown[][]): HeaderSelection {
  let bestScore = 0;
  let bestMap = new Map<string, number>();
  let bestIndex = -1;

  const maxRowsToInspect = Math.min(rows.length, 4);
  for (let index = 0; index < maxRowsToInspect; index += 1) {
    const map = buildHeaderMap(rows[index]);
    const score = scoreHeaderMap(map);
    if (score > bestScore) {
      bestScore = score;
      bestMap = map;
      bestIndex = index;
    }
  }

  if (bestScore >= 2 && bestIndex >= 0) {
    return { headerMap: bestMap, headerRowIndex: bestIndex, hasHeaders: true };
  }

  return { headerMap: new Map(), headerRowIndex: -1, hasHeaders: false };
}

function readCell(row: unknown[], headerMap: Map<string, number>, names: string[], fallbackIndex: number, hasHeaders: boolean): string {
  for (const name of names) {
    const mappedIndex = headerMap.get(name);
    if (mappedIndex !== undefined) {
      return String(row[mappedIndex] || "");
    }
  }

  return hasHeaders ? "" : String(row[fallbackIndex] || "");
}

function normalizeHiringStage(stage: string): HiringStage {
  const normalized = stage.trim().toLowerCase();
  if (HIRING_STAGES.has(normalized as HiringStage)) {
    return normalized as HiringStage;
  }

  return "applied";
}

function sanitizeForEmail(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "imported";
}

function parseHiringRow(
  row: unknown[],
  index: number,
  headerMap: Map<string, number>,
  hasHeaders: boolean,
  dataRowStartIndex: number,
  defaults: { source: string; stage: HiringStage },
): HiringApplicantRecord | null {
  if (!row.some((cell) => String(cell ?? "").trim().length > 0)) {
    return null;
  }

  const externalId =
    readCell(row, headerMap, [...HIRING_HEADER_GROUPS.externalId], 0, hasHeaders).trim() ||
    `sheet-row-${dataRowStartIndex + index + 1}`;

  const fullName =
    readCell(row, headerMap, [...HIRING_HEADER_GROUPS.fullName], 1, hasHeaders).trim() ||
    `Applicant ${index + 1}`;

  const email =
    readCell(row, headerMap, [...HIRING_HEADER_GROUPS.email], 2, hasHeaders).trim().toLowerCase() ||
    `candidate-${sanitizeForEmail(externalId)}@import.local`;

  const stage = normalizeHiringStage(
    readCell(row, headerMap, [...HIRING_HEADER_GROUPS.stage], 3, hasHeaders).trim() || defaults.stage,
  );

  const source =
    readCell(row, headerMap, [...HIRING_HEADER_GROUPS.source], 4, hasHeaders).trim().toLowerCase() ||
    defaults.source;

  return {
    source,
    externalId,
    fullName,
    email,
    stage,
  };
}

function extractSpreadsheetId(link: string): string | null {
  const text = link.trim();
  if (!text) {
    return null;
  }

  const match = text.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match?.[1] || null;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function createSheetsClient(serviceAccountRaw?: string) {
  if (serviceAccountRaw && serviceAccountRaw.trim().length > 0) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(serviceAccountRaw);
    } catch {
      throw new HiringSyncIssue(
        "GOOGLE_SERVICE_ACCOUNT_INVALID",
        "GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON.",
      );
    }

    if (!isObjectRecord(parsed)) {
      throw new HiringSyncIssue(
        "GOOGLE_SERVICE_ACCOUNT_INVALID",
        "GOOGLE_SERVICE_ACCOUNT_JSON must be a JSON object.",
      );
    }

    const clientEmail = typeof parsed.client_email === "string" ? parsed.client_email : undefined;
    const privateKey = typeof parsed.private_key === "string" ? parsed.private_key : undefined;

    if (clientEmail && privateKey) {
      const auth = new google.auth.JWT(clientEmail, undefined, privateKey, [GOOGLE_SHEETS_READONLY_SCOPE]);
      return google.sheets({ version: "v4", auth });
    }

    try {
      const auth = new google.auth.GoogleAuth({
        credentials: parsed,
        scopes: [GOOGLE_SHEETS_READONLY_SCOPE],
      });
      await auth.getClient();
      return google.sheets({ version: "v4", auth });
    } catch {
      throw new HiringSyncIssue(
        "GOOGLE_SERVICE_ACCOUNT_INVALID",
        "GOOGLE_SERVICE_ACCOUNT_JSON is present but could not be used for Google authentication.",
      );
    }
  }

  try {
    const auth = new google.auth.GoogleAuth({ scopes: [GOOGLE_SHEETS_READONLY_SCOPE] });
    await auth.getClient();
    return google.sheets({ version: "v4", auth });
  } catch {
    throw new HiringSyncIssue(
      "GOOGLE_ADC_AUTH_FAILED",
      "ADC authentication failed. Configure Google credentials for hiring Google Sheets sync.",
    );
  }
}

function toHiringSyncIssue(error: unknown): HiringSyncIssue {
  if (error instanceof HiringSyncIssue) {
    return error;
  }

  const details = error as { code?: number | string; message?: string };
  const numericCode = typeof details.code === "number" ? details.code : Number.NaN;
  const message = typeof details.message === "string" ? details.message : "Failed to read hiring data from Google Sheets.";
  const normalizedMessage = message.toLowerCase();

  if (
    numericCode === 401 ||
    numericCode === 403 ||
    normalizedMessage.includes("permission") ||
    normalizedMessage.includes("forbidden")
  ) {
    return new HiringSyncIssue(
      "GOOGLE_SHEETS_PERMISSION_DENIED",
      "Google Sheets access was denied. Share the sheet with the configured Google identity as a Viewer.",
    );
  }

  if (numericCode === 404 || normalizedMessage.includes("not found")) {
    return new HiringSyncIssue(
      "GOOGLE_SHEETS_LINK_INVALID",
      "The configured hiring Google Sheets link is invalid or no longer accessible.",
    );
  }

  return new HiringSyncIssue("GOOGLE_SHEETS_READ_FAILED", `Failed to read Google Sheets hiring data: ${message}`);
}
