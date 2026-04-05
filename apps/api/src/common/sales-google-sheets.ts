import { google } from "googleapis";
import { PrismaService } from "../prisma/prisma.service";

export type SalesStatus = "new" | "contacted" | "qualified" | "won" | "lost";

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

const VALUE_ESTIMATE_MAP: Record<string, number> = {
  low: 1000,
  mid: 5000,
  high: 15000,
};

const SALES_STATUSES: SalesStatus[] = ["new", "contacted", "qualified", "won", "lost"];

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

  if (!spreadsheetId || !serviceAccountRaw) {
    return [];
  }

  const creds = JSON.parse(serviceAccountRaw) as { client_email: string; private_key: string };
  const auth = new google.auth.JWT(creds.client_email, undefined, creds.private_key, ["https://www.googleapis.com/auth/spreadsheets.readonly"]);
  const sheets = google.sheets({ version: "v4", auth });
  const meta = await sheets.spreadsheets.get({ spreadsheetId });
  const sheetName = meta.data.sheets?.[0]?.properties?.title || "Sheet1";
  const response = await sheets.spreadsheets.values.get({ spreadsheetId, range: `${sheetName}!A:Z` });
  const rows = response.data.values || [];

  if (!rows.length) {
    return [];
  }

  const headerMap = buildHeaderMap(rows[0]);
  const hasHeaders = headerMap.size > 0;
  const dataRows = hasHeaders ? rows.slice(1) : rows;

  return dataRows
    .map((row, index) => parseSalesRow(row, index, headerMap, hasHeaders))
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
    const header = normalizeHeader(value);
    if (header) {
      map.set(header, index);
    }
  });

  return map;
}

function parseSalesRow(
  row: unknown[],
  index: number,
  headerMap: Map<string, number>,
  hasHeaders: boolean,
): SalesLeadRecord | null {
  const getCell = (names: string[], fallbackIndex: number): unknown => {
    for (const name of names) {
      const mappedIndex = headerMap.get(name);
      if (mappedIndex !== undefined) {
        return row[mappedIndex];
      }
    }

    return hasHeaders ? undefined : row[fallbackIndex];
  };

  const source = String(getCell(["source"], 0) || "google-sheets").trim() || "google-sheets";
  const externalIdFallback = hasHeaders ? `row-${index + 2}` : `row-${index + 1}`;
  const externalId = String(getCell(["externalid", "externalid", "recordid", "id"], 1) || "").trim() || externalIdFallback;
  const companyName = String(getCell(["companyname", "company", "name"], 2) || `Lead ${index + 1}`).trim() || `Lead ${index + 1}`;
  const valueEstimate = normalizeValueEstimate(getCell(["valueestimate", "value", "pipelinevalue"], 3));
  const status = normalizeStatus(getCell(["status"], 4));

  if (!externalId) {
    return null;
  }

  return { source, externalId, companyName, valueEstimate, status };
}

function normalizeHeader(value: unknown): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function normalizeValueEstimate(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  const text = String(value || "").trim().toLowerCase();
  if (text in VALUE_ESTIMATE_MAP) {
    return VALUE_ESTIMATE_MAP[text];
  }

  const parsed = Number(text.replace(/[^0-9.-]/g, ""));
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }

  return VALUE_ESTIMATE_MAP.mid;
}

function normalizeStatus(value: unknown): SalesStatus {
  const text = String(value || "").trim().toLowerCase();
  if (SALES_STATUSES.includes(text as SalesStatus)) {
    return text as SalesStatus;
  }

  return "new";
}