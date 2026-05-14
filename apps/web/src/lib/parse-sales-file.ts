import * as XLSX from "xlsx";

export type SalesLeadInput = {
  source: string;
  externalId: string;
  companyName: string;
  valueEstimate: number;
  status: "new" | "contacted" | "qualified" | "won" | "lost";
};

export type ParseSalesFileResult = {
  leads: SalesLeadInput[];
  totalRows: number;
  skippedRows: number;
};

const HEADER_GROUPS = {
  source: ["source", "segment", "channel"],
  externalId: ["externalid", "recordid", "id", "leadid", "date", "transactiondate"],
  companyName: ["companyname", "company", "name", "account", "day"],
  valueEstimate: ["valueestimate", "value", "pipelinevalue", "totalrevenue", "totalsales", "revenue", "amount", "total"],
  status: ["status", "stage", "dealstatus", "pipelinestatus"],
} as const;

const VALID_STATUSES = new Set(["new", "contacted", "qualified", "won", "lost"]);

const VALUE_ESTIMATE_WORDS: Record<string, number> = {
  low: 1000,
  mid: 5000,
  high: 15000,
};

function normalizeHeader(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function normalizeValueEstimate(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const text = String(value ?? "").trim().toLowerCase();
  if (text in VALUE_ESTIMATE_WORDS) return VALUE_ESTIMATE_WORDS[text];
  const parsed = Number(text.replace(/[^0-9.-]/g, ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : VALUE_ESTIMATE_WORDS.mid;
}

function normalizeStatus(value: unknown): SalesLeadInput["status"] {
  const text = String(value ?? "").trim().toLowerCase();
  return VALID_STATUSES.has(text) ? (text as SalesLeadInput["status"]) : "new";
}

function buildHeaderMap(row: unknown[]): Map<string, number> {
  const map = new Map<string, number>();
  row.forEach((cell, idx) => {
    const key = normalizeHeader(cell);
    if (key && !map.has(key)) map.set(key, idx);
  });
  return map;
}

function scoreHeaderMap(map: Map<string, number>): number {
  let score = 0;
  if (HEADER_GROUPS.valueEstimate.some((h) => map.has(h))) score += 3;
  if (HEADER_GROUPS.externalId.some((h) => map.has(h))) score += 2;
  if (HEADER_GROUPS.companyName.some((h) => map.has(h))) score += 2;
  if (HEADER_GROUPS.status.some((h) => map.has(h))) score += 1;
  if (HEADER_GROUPS.source.some((h) => map.has(h))) score += 1;
  return score;
}

function findHeaderRow(rows: unknown[][]): {
  headerMap: Map<string, number>;
  headerRowIndex: number;
  hasHeaders: boolean;
} {
  let bestScore = 0;
  let bestMap = new Map<string, number>();
  let bestIndex = -1;

  const limit = Math.min(rows.length, 4);
  for (let i = 0; i < limit; i++) {
    const map = buildHeaderMap(rows[i]);
    const score = scoreHeaderMap(map);
    if (score > bestScore) {
      bestScore = score;
      bestMap = map;
      bestIndex = i;
    }
  }

  return bestScore >= 2 && bestIndex >= 0
    ? { headerMap: bestMap, headerRowIndex: bestIndex, hasHeaders: true }
    : { headerMap: new Map(), headerRowIndex: -1, hasHeaders: false };
}

function getCell(
  row: unknown[],
  names: readonly string[],
  fallbackIndex: number,
  headerMap: Map<string, number>,
  hasHeaders: boolean,
): unknown {
  for (const name of names) {
    const idx = headerMap.get(name);
    if (idx !== undefined) return row[idx];
  }
  return hasHeaders ? undefined : row[fallbackIndex];
}

function parseRow(
  row: unknown[],
  rowIndex: number,
  dataStart: number,
  headerMap: Map<string, number>,
  hasHeaders: boolean,
): SalesLeadInput | null {
  if (!row.some((cell) => String(cell ?? "").trim())) return null;

  const source =
    String(getCell(row, HEADER_GROUPS.source, 0, headerMap, hasHeaders) ?? "csv-excel").trim() || "csv-excel";
  const externalId =
    String(getCell(row, HEADER_GROUPS.externalId, 1, headerMap, hasHeaders) ?? "").trim() ||
    `row-${dataStart + rowIndex + 1}`;
  const companyName =
    String(
      getCell(row, HEADER_GROUPS.companyName, 2, headerMap, hasHeaders) ?? `Lead ${rowIndex + 1}`,
    ).trim() || `Lead ${rowIndex + 1}`;
  const valueEstimate = normalizeValueEstimate(
    getCell(row, HEADER_GROUPS.valueEstimate, 3, headerMap, hasHeaders),
  );
  const status = normalizeStatus(getCell(row, HEADER_GROUPS.status, 4, headerMap, hasHeaders));

  return { source, externalId, companyName, valueEstimate, status };
}

export async function parseSalesFile(file: File): Promise<ParseSalesFileResult> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array" });
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];

  if (!firstSheet) {
    return { leads: [], totalRows: 0, skippedRows: 0 };
  }

  const rows = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, { header: 1, defval: "" });

  if (rows.length === 0) {
    return { leads: [], totalRows: 0, skippedRows: 0 };
  }

  const { headerMap, headerRowIndex, hasHeaders } = findHeaderRow(rows);
  const dataStart = hasHeaders ? headerRowIndex + 1 : 0;
  const dataRows = rows.slice(dataStart);

  const leads: SalesLeadInput[] = [];
  let skippedRows = 0;

  for (let i = 0; i < dataRows.length; i++) {
    const lead = parseRow(dataRows[i], i, dataStart, headerMap, hasHeaders);
    if (lead) {
      leads.push(lead);
    } else {
      skippedRows++;
    }
  }

  return { leads, totalRows: dataRows.length, skippedRows };
}
