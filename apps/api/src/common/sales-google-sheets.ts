import { google } from "googleapis";
import type { PrismaService } from "../prisma/prisma.service";
import {
  normalizeSalesHeader,
  normalizeSalesStatus,
  normalizeSalesValueEstimate,
  type SalesStatus,
} from "./sales-normalization";

export type SalesSyncIssueCode =
  | "GOOGLE_SHEETS_LINK_INVALID"
  | "GOOGLE_SERVICE_ACCOUNT_MISSING"
  | "GOOGLE_SERVICE_ACCOUNT_INVALID"
  | "GOOGLE_ADC_AUTH_FAILED"
  | "GOOGLE_SHEETS_PERMISSION_DENIED"
  | "GOOGLE_SHEETS_READ_FAILED"
  | "GOOGLE_SHEETS_EMPTY";

export class SalesSyncIssue extends Error {
  constructor(
    public readonly code: SalesSyncIssueCode,
    message: string,
  ) {
    super(message);
    this.name = "SalesSyncIssue";
  }
}

export type SalesLeadRecord = {
  source: string;
  externalId: string;
  companyName: string;
  valueEstimate: number;
  status: SalesStatus;
};

type SalesOnboardingAnswers = {
  "sales-required"?: {
    source?: string;
    externalId?: string;
    companyName?: string;
    googleSheetsLink?: string;
  };
};

const SALES_HEADER_GROUPS = {
  source: ["source", "segment", "channel"],
  externalId: ["externalid", "recordid", "id", "leadid", "date", "transactiondate"],
  companyName: ["companyname", "company", "name", "account", "day"],
  valueEstimate: ["valueestimate", "value", "pipelinevalue", "totalrevenue", "totalsales", "revenue", "amount", "total"],
  status: ["status", "stage", "dealstatus", "pipelinestatus"],
} as const;

type HeaderSelection = {
  headerMap: Map<string, number>;
  headerRowIndex: number;
  hasHeaders: boolean;
};

const GOOGLE_SHEETS_READONLY_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";

export async function getConfiguredSalesGoogleSheetsLink(prisma: PrismaService, tenantId: string): Promise<string | null> {
  const session = await prisma.onboardingSession.findUnique({
    where: { tenantId },
    select: { answers: true },
  });

  const answers = session?.answers as SalesOnboardingAnswers | null | undefined;
  const salesStep = answers?.["sales-required"];

  if (!salesStep || salesStep.source !== "google-sheets") {
    return null;
  }

  const link = String(salesStep.googleSheetsLink || "").trim();
  return link || null;
}

export async function loadSalesLeadsFromGoogleSheet(link: string): Promise<SalesLeadRecord[]> {
  const spreadsheetId = extractSpreadsheetId(link);
  const serviceAccountRaw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;

  if (!spreadsheetId) {
    throw new SalesSyncIssue("GOOGLE_SHEETS_LINK_INVALID", "Sales Google Sheets link is invalid.");
  }

  const sheets = await createSheetsClient(serviceAccountRaw);

  let rows: unknown[][] = [];
  try {
    const meta = await sheets.spreadsheets.get({ spreadsheetId });
    const sheetName = meta.data.sheets?.[0]?.properties?.title || "Sheet1";
    const response = await sheets.spreadsheets.values.get({ spreadsheetId, range: `${sheetName}!A:Z` });
    rows = (response.data.values || []) as unknown[][];
  } catch (error) {
    throw toSalesSyncIssue(error);
  }

  if (!rows.length) {
    throw new SalesSyncIssue("GOOGLE_SHEETS_EMPTY", "The configured Google Sheet has no rows.");
  }

  const { headerMap, hasHeaders, headerRowIndex } = findHeaderSelection(rows);
  const dataRowStartIndex = hasHeaders ? headerRowIndex + 1 : 0;
  const dataRows = rows.slice(dataRowStartIndex);

  if (!dataRows.length) {
    throw new SalesSyncIssue("GOOGLE_SHEETS_EMPTY", "The configured Google Sheet has no data rows after headers.");
  }

  return dataRows
    .map((row, index) => parseSalesRow(row, index, headerMap, hasHeaders, dataRowStartIndex))
    .filter((row): row is SalesLeadRecord => row !== null);
}

export async function persistSalesLeads(prisma: PrismaService, tenantId: string, leads: SalesLeadRecord[]) {
  for (const lead of leads) {
    await prisma.salesLead.upsert({
      where: { tenantId_externalId: { tenantId, externalId: lead.externalId } },
      create: { tenantId, ...lead },
      update: { ...lead },
    });
  }
}

export async function syncSalesLeadsFromConfiguredGoogleSheet(prisma: PrismaService, tenantId: string): Promise<number> {
  const link = await getConfiguredSalesGoogleSheetsLink(prisma, tenantId);
  if (!link) {
    return 0;
  }

  const leads = await loadSalesLeadsFromGoogleSheet(link);
  if (leads.length === 0) {
    throw new SalesSyncIssue("GOOGLE_SHEETS_EMPTY", "No parseable sales rows were found in the configured Google Sheet.");
  }

  await persistSalesLeads(prisma, tenantId, leads);
  return leads.length;
}

function extractSpreadsheetId(link: string): string | null {
  const text = link.trim();
  if (!text) {
    return null;
  }

  const match = text.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match?.[1] || null;
}

function buildHeaderMap(row: unknown[] | undefined): Map<string, number> {
  const map = new Map<string, number>();
  if (!row) return map;

  row.forEach((value, index) => {
    const header = normalizeSalesHeader(value);
    if (header && !map.has(header)) {
      map.set(header, index);
    }
  });

  return map;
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

function scoreHeaderMap(headerMap: Map<string, number>): number {
  let score = 0;

  if (hasMappedHeader(headerMap, SALES_HEADER_GROUPS.valueEstimate)) {
    score += 3;
  }
  if (hasMappedHeader(headerMap, SALES_HEADER_GROUPS.externalId)) {
    score += 2;
  }
  if (hasMappedHeader(headerMap, SALES_HEADER_GROUPS.companyName)) {
    score += 2;
  }
  if (hasMappedHeader(headerMap, SALES_HEADER_GROUPS.status)) {
    score += 1;
  }
  if (hasMappedHeader(headerMap, SALES_HEADER_GROUPS.source)) {
    score += 1;
  }

  return score;
}

function hasMappedHeader(headerMap: Map<string, number>, names: readonly string[]): boolean {
  return names.some((name) => headerMap.has(name));
}

function parseSalesRow(
  row: unknown[],
  index: number,
  headerMap: Map<string, number>,
  hasHeaders: boolean,
  dataRowStartIndex: number,
): SalesLeadRecord | null {
  if (!row.some((cell) => String(cell ?? "").trim().length > 0)) {
    return null;
  }

  const getCell = (names: string[], fallbackIndex: number): unknown => {
    for (const name of names) {
      const mappedIndex = headerMap.get(name);
      if (mappedIndex !== undefined) {
        return row[mappedIndex];
      }
    }

    return hasHeaders ? undefined : row[fallbackIndex];
  };

  const source = String(getCell([...SALES_HEADER_GROUPS.source], 0) || "google-sheets").trim() || "google-sheets";
  const externalIdFallback = `row-${dataRowStartIndex + index + 1}`;
  const externalId = String(getCell([...SALES_HEADER_GROUPS.externalId], 1) || "").trim() || externalIdFallback;
  const companyName = String(
    getCell([...SALES_HEADER_GROUPS.companyName], 2) ||
      getCell(["date", "transactiondate"], 1) ||
      `Lead ${index + 1}`,
  ).trim() || `Lead ${index + 1}`;
  const valueEstimate = normalizeSalesValueEstimate(getCell([...SALES_HEADER_GROUPS.valueEstimate], 3));
  const status = normalizeSalesStatus(getCell([...SALES_HEADER_GROUPS.status], 4));

  if (!externalId) {
    return null;
  }

  return { source, externalId, companyName, valueEstimate, status };
}

type ParsedGoogleCredentials =
  | {
      kind: "service-account";
      clientEmail: string;
      privateKey: string;
    }
  | {
      kind: "google-auth";
      credentials: Record<string, unknown>;
    };

type GoogleAuthOptions = NonNullable<ConstructorParameters<typeof google.auth.GoogleAuth>[0]>;
type GoogleAuthCredentials = Exclude<GoogleAuthOptions["credentials"], undefined>;

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseGoogleCredentials(serviceAccountRaw: string): ParsedGoogleCredentials {
  let parsed: unknown;

  try {
    parsed = JSON.parse(serviceAccountRaw);
  } catch {
    throw new SalesSyncIssue(
      "GOOGLE_SERVICE_ACCOUNT_INVALID",
      "GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON. Check how the secret is stored in your runtime environment.",
    );
  }

  if (!isObjectRecord(parsed)) {
    throw new SalesSyncIssue(
      "GOOGLE_SERVICE_ACCOUNT_INVALID",
      "GOOGLE_SERVICE_ACCOUNT_JSON must be a JSON object.",
    );
  }

  const clientEmail = typeof parsed.client_email === "string" ? parsed.client_email : undefined;
  const privateKey = typeof parsed.private_key === "string" ? parsed.private_key : undefined;

  if (clientEmail && privateKey) {
    return {
      kind: "service-account",
      clientEmail,
      privateKey,
    };
  }

  return {
    kind: "google-auth",
    credentials: parsed,
  };
}

async function createSheetsClient(serviceAccountRaw?: string) {
  if (serviceAccountRaw && serviceAccountRaw.trim().length > 0) {
    const parsedCredentials = parseGoogleCredentials(serviceAccountRaw);

    if (parsedCredentials.kind === "service-account") {
      const auth = new google.auth.JWT(
        parsedCredentials.clientEmail,
        undefined,
        parsedCredentials.privateKey,
        [GOOGLE_SHEETS_READONLY_SCOPE],
      );
      return google.sheets({ version: "v4", auth });
    }

    try {
      const auth = new google.auth.GoogleAuth({
        credentials: parsedCredentials.credentials as GoogleAuthCredentials,
        scopes: [GOOGLE_SHEETS_READONLY_SCOPE],
      });
      await auth.getClient();
      return google.sheets({ version: "v4", auth });
    } catch {
      throw new SalesSyncIssue(
        "GOOGLE_SERVICE_ACCOUNT_INVALID",
        "GOOGLE_SERVICE_ACCOUNT_JSON is present but could not be used for Google authentication. For keyless Azure deployments, set it to a valid external_account or impersonated credentials JSON.",
      );
    }
  }

  try {
    const auth = new google.auth.GoogleAuth({ scopes: [GOOGLE_SHEETS_READONLY_SCOPE] });
    await auth.getClient();
    return google.sheets({ version: "v4", auth });
  } catch {
    throw new SalesSyncIssue(
      "GOOGLE_ADC_AUTH_FAILED",
      "ADC authentication failed. In Azure, configure workload identity credentials and set GOOGLE_SERVICE_ACCOUNT_JSON to external_account JSON, or provide GOOGLE_APPLICATION_CREDENTIALS.",
    );
  }
}

function toSalesSyncIssue(error: unknown): SalesSyncIssue {
  if (error instanceof SalesSyncIssue) {
    return error;
  }

  const details = error as { code?: number | string; message?: string };
  const numericCode = typeof details.code === "number" ? details.code : Number.NaN;
  const message = typeof details.message === "string" ? details.message : "Failed to read sales data from Google Sheets.";
  const normalizedMessage = message.toLowerCase();

  if (
    numericCode === 401 ||
    numericCode === 403 ||
    normalizedMessage.includes("permission") ||
    normalizedMessage.includes("forbidden")
  ) {
    return new SalesSyncIssue(
      "GOOGLE_SHEETS_PERMISSION_DENIED",
      "Google Sheets access was denied. Share the sheet with the service account or active ADC identity as a Viewer.",
    );
  }

  if (numericCode === 404 || normalizedMessage.includes("not found")) {
    return new SalesSyncIssue(
      "GOOGLE_SHEETS_LINK_INVALID",
      "The configured Google Sheets link is invalid or no longer accessible.",
    );
  }

  return new SalesSyncIssue("GOOGLE_SHEETS_READ_FAILED", `Failed to read Google Sheets sales data: ${message}`);
}
