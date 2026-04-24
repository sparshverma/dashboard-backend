/**
 * Sales Record Parser
 *
 * Dynamically detects columns from any sales/revenue spreadsheet:
 *   - Date column (aliases: date, day, transactiondate, saledate, month)
 *   - Identifier column (aliases: id, recordid, sno, serial, no)
 *   - Numeric revenue columns → become dynamic categories
 *   - Total column (aliases: total, totalrevenue, totalsales, grandtotal)
 *
 * Guided by the Pipeline Analyst agent:
 *   "Segment metrics ruthlessly — blended averages hide problems."
 *   "Always segment metrics before drawing conclusions."
 */

// ── Public types ──────────────────────────────────────────────────────

import { inferSalesCurrency } from "./sales-currency";

export type ParsedSalesRecord = {
  externalId: string;
  recordDate: Date;
  categoryValues: Record<string, number>;
  totalValue: number;
  rawRow: unknown[];
};

export type ParsedSalesSheet = {
  categories: string[];
  totalColumn: string | null;
  dateColumn: string | null;
  currencyCode: string | null;
  currencySymbol: string | null;
  currencyDisplayName: string | null;
  currencySource: "cell-value" | "header" | "text" | null;
  records: ParsedSalesRecord[];
};

// ── Header alias groups ───────────────────────────────────────────────

const DATE_ALIASES = new Set([
  "date",
  "day",
  "transactiondate",
  "saledate",
  "month",
  "period",
  "orderdate",
  "invoicedate",
]);

const ID_ALIASES = new Set([
  "id",
  "recordid",
  "sno",
  "serial",
  "no",
  "serialno",
  "slno",
  "srno",
  "rowid",
  "transactionid",
  "orderid",
  "invoiceno",
]);

const TOTAL_ALIASES = new Set([
  "total",
  "totalrevenue",
  "totalsales",
  "grandtotal",
  "totalamount",
  "revenue",
  "netsales",
  "grosssales",
  "amount",
]);

const SKIP_ALIASES = new Set([
  ...ID_ALIASES,
  "notes",
  "comment",
  "comments",
  "description",
  "remark",
  "remarks",
  // Operational / non-revenue metrics (Pipeline Analyst: segment cleanly)
  "covers",
  "pax",
  "guests",
  "guestcount",
  "headcount",
  "avgspend",
  "averagespend",
  "avgcheck",
  "averagecheck",
  "foodcost",
  "laborcost",
  "costpercent",
  "costpercentage",
  "margin",
  "marginpercent",
  // Profit columns should be skipped — they are derived, not revenue
  "netprofit",
  "grossprofit",
  "profit",
  "ebitda",
  "operatingprofit",
]);

// ── Normalizer ────────────────────────────────────────────────────────

function normalizeHeader(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function toOriginalHeaderName(value: unknown): string {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ");
}

// ── Header classification ─────────────────────────────────────────────

type ColumnClassification = {
  index: number;
  originalName: string;
  normalizedName: string;
  role: "date" | "id" | "total" | "category" | "skip";
};

function classifyColumns(headerRow: unknown[]): ColumnClassification[] {
  return headerRow.map((cell, index) => {
    const normalized = normalizeHeader(cell);
    const original = toOriginalHeaderName(cell);

    let role: ColumnClassification["role"];

    if (DATE_ALIASES.has(normalized)) {
      role = "date";
    } else if (ID_ALIASES.has(normalized)) {
      role = "id";
    } else if (TOTAL_ALIASES.has(normalized)) {
      role = "total";
    } else if (SKIP_ALIASES.has(normalized) || normalized.length === 0) {
      role = "skip";
    } else if (normalized.endsWith("percent") || original.endsWith("%")) {
      // Auto-skip columns with percentage suffix (Data Engineer: cleanse at Silver layer)
      role = "skip";
    } else {
      role = "category";
    }

    return { index, originalName: original, normalizedName: normalized, role };
  });
}

// ── Header row detection ──────────────────────────────────────────────

type HeaderDetectionResult = {
  headerRowIndex: number;
  columns: ColumnClassification[];
  hasHeaders: boolean;
};

function scoreHeaderRow(row: unknown[]): number {
  let score = 0;
  for (const cell of row) {
    const normalized = normalizeHeader(cell);
    if (!normalized) continue;

    if (DATE_ALIASES.has(normalized)) score += 3;
    else if (TOTAL_ALIASES.has(normalized)) score += 3;
    else if (ID_ALIASES.has(normalized)) score += 2;
    else if (/^[a-z]+$/.test(normalized) && normalized.length > 2) score += 1;
  }
  return score;
}

function detectHeaderRow(rows: unknown[][]): HeaderDetectionResult {
  const maxInspect = Math.min(rows.length, 5);
  let bestScore = 0;
  let bestIndex = -1;

  for (let i = 0; i < maxInspect; i++) {
    const score = scoreHeaderRow(rows[i]);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }

  if (bestScore >= 3 && bestIndex >= 0) {
    return {
      headerRowIndex: bestIndex,
      columns: classifyColumns(rows[bestIndex]),
      hasHeaders: true,
    };
  }

  // No clear header row — treat first row as data, auto-classify by content
  return {
    headerRowIndex: -1,
    columns: [],
    hasHeaders: false,
  };
}

// ── Verify category columns contain numeric data ──────────────────────

function verifyCategoryColumnsAreNumeric(
  columns: ColumnClassification[],
  dataRows: unknown[][],
): ColumnClassification[] {
  const sampleSize = Math.min(dataRows.length, 10);

  return columns.map((col) => {
    if (col.role !== "category") return col;

    let numericCount = 0;
    for (let i = 0; i < sampleSize; i++) {
      const cellValue = dataRows[i]?.[col.index];
      if (cellValue === null || cellValue === undefined || String(cellValue).trim() === "") continue;
      const parsed = parseNumericValue(cellValue);
      if (Number.isFinite(parsed) && parsed >= 0) numericCount++;
    }

    // If fewer than half the sampled rows have numeric values, skip this column
    if (numericCount < Math.max(1, sampleSize * 0.4)) {
      return { ...col, role: "skip" as const };
    }

    return col;
  });
}

// ── Numeric value parsing ─────────────────────────────────────────────

function parseNumericValue(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;

  const text = String(value ?? "")
    .trim()
    .replace(/[₹$€£¥,\s]+/g, "");

  if (!text) return 0;

  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : 0;
}

// ── Date parsing ──────────────────────────────────────────────────────

const MONTH_NAMES: Record<string, number> = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2,
  apr: 3, april: 3, may: 4, jun: 5, june: 5,
  jul: 6, july: 6, aug: 7, august: 7, sep: 8, september: 8,
  oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
};

function parseRecordDate(value: unknown, rowIndex: number): Date {
  if (value instanceof Date && !isNaN(value.getTime())) return value;

  const text = String(value ?? "").trim();

  // Try ISO format: YYYY-MM-DD
  const isoMatch = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const d = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    if (!isNaN(d.getTime())) return d;
  }

  // Try DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = text.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    // Heuristic: if first number > 12, it's day; otherwise ambiguous, assume DD/MM
    const d = new Date(year, month - 1, day);
    if (!isNaN(d.getTime())) return d;
  }

  // Try MM/DD/YYYY
  const mdyMatch = text.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (mdyMatch) {
    const m = Number(mdyMatch[1]);
    const d = Number(mdyMatch[2]);
    if (m <= 12) {
      const date = new Date(Number(mdyMatch[3]), m - 1, d);
      if (!isNaN(date.getTime())) return date;
    }
  }

  // Try DD-Mon-YYYY (e.g., "15-Jan-2025")
  const dMonYMatch = text.match(/^(\d{1,2})[/\-.\s]+([a-zA-Z]+)[/\-.\s]+(\d{4})$/);
  if (dMonYMatch) {
    const day = Number(dMonYMatch[1]);
    const monthStr = dMonYMatch[2].toLowerCase();
    const year = Number(dMonYMatch[3]);
    const monthIdx = MONTH_NAMES[monthStr];
    if (monthIdx !== undefined) {
      const d = new Date(year, monthIdx, day);
      if (!isNaN(d.getTime())) return d;
    }
  }

  // Try "Month YYYY" (e.g., "January 2025")
  const monthYearMatch = text.match(/^([a-zA-Z]+)\s+(\d{4})$/);
  if (monthYearMatch) {
    const monthStr = monthYearMatch[1].toLowerCase();
    const year = Number(monthYearMatch[2]);
    const monthIdx = MONTH_NAMES[monthStr];
    if (monthIdx !== undefined) {
      return new Date(year, monthIdx, 1);
    }
  }

  // Try pure numeric (day of month — infer current month/year)
  const numericValue = Number(text);
  if (Number.isFinite(numericValue) && numericValue >= 1 && numericValue <= 31) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), numericValue);
  }

  // Try native Date parse as last resort
  const nativeParsed = new Date(text);
  if (!isNaN(nativeParsed.getTime())) return nativeParsed;

  // Fallback: use today's date offset by row index
  const fallback = new Date();
  fallback.setDate(fallback.getDate() - rowIndex);
  return fallback;
}

// ── Main parser ───────────────────────────────────────────────────────

export function parseSalesSheet(rows: unknown[][]): ParsedSalesSheet {
  const detectedCurrency = inferSalesCurrency(rows);

  if (!rows.length) {
    return {
      categories: [],
      totalColumn: null,
      dateColumn: null,
      currencyCode: detectedCurrency?.code ?? null,
      currencySymbol: detectedCurrency?.symbol ?? null,
      currencyDisplayName: detectedCurrency?.displayName ?? null,
      currencySource: detectedCurrency?.source ?? null,
      records: [],
    };
  }

  const detection = detectHeaderRow(rows);

  if (!detection.hasHeaders) {
    return parseFallbackSheet(rows, detectedCurrency);
  }

  const dataStartIndex = detection.headerRowIndex + 1;
  const dataRows = rows.slice(dataStartIndex);

  if (!dataRows.length) {
    return {
      categories: [],
      totalColumn: null,
      dateColumn: null,
      currencyCode: detectedCurrency?.code ?? null,
      currencySymbol: detectedCurrency?.symbol ?? null,
      currencyDisplayName: detectedCurrency?.displayName ?? null,
      currencySource: detectedCurrency?.source ?? null,
      records: [],
    };
  }

  // Re-validate category columns against actual data
  const columns = verifyCategoryColumnsAreNumeric(detection.columns, dataRows);

  const dateCol = columns.find((c) => c.role === "date") ?? null;
  const idCol = columns.find((c) => c.role === "id") ?? null;
  const totalCol = columns.find((c) => c.role === "total") ?? null;
  const categoryCols = columns.filter((c) => c.role === "category");

  const categoryNames = categoryCols.map((c) => c.originalName);

  const records: ParsedSalesRecord[] = [];

  // Summary row keywords to filter out (Data Engineer: cleanse at Silver layer)
  const SUMMARY_KEYWORDS = new Set([
    "total", "avg", "average", "sum", "grandtotal", "subtotal",
    "totalavg", "totalaverage", "summary",
  ]);

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i];
    if (!row || !row.some((cell) => String(cell ?? "").trim().length > 0)) continue;

    // Skip summary/total rows
    const anchorCol = dateCol ?? idCol;
    if (anchorCol) {
      const anchorValue = normalizeHeader(row[anchorCol.index]);
      if (SUMMARY_KEYWORDS.has(anchorValue) || anchorValue.startsWith("total")) {
        continue;
      }
    }

    const externalId = idCol
      ? String(row[idCol.index] ?? "").trim() || `row-${dataStartIndex + i + 1}`
      : dateCol
        ? String(row[dateCol.index] ?? "").trim() || `row-${dataStartIndex + i + 1}`
        : `row-${dataStartIndex + i + 1}`;

    const recordDate = dateCol
      ? parseRecordDate(row[dateCol.index], i)
      : parseRecordDate(idCol ? row[idCol.index] : undefined, i);

    const categoryValues: Record<string, number> = {};
    let computedTotal = 0;

    for (const catCol of categoryCols) {
      const value = parseNumericValue(row[catCol.index]);
      categoryValues[catCol.originalName] = value;
      computedTotal += value;
    }

    const totalValue = totalCol
      ? parseNumericValue(row[totalCol.index])
      : computedTotal;

    // If there's a total column, also store it as a category for display
    if (totalCol) {
      categoryValues[totalCol.originalName] = totalValue;
    }

    records.push({
      externalId,
      recordDate,
      categoryValues,
      totalValue,
      rawRow: row,
    });
  }

  return {
    categories: totalCol
      ? [...categoryNames, totalCol.originalName]
      : categoryNames,
    totalColumn: totalCol?.originalName ?? null,
    dateColumn: dateCol?.originalName ?? null,
    currencyCode: detectedCurrency?.code ?? null,
    currencySymbol: detectedCurrency?.symbol ?? null,
    currencyDisplayName: detectedCurrency?.displayName ?? null,
    currencySource: detectedCurrency?.source ?? null,
    records,
  };
}

// ── Fallback parser (no clear headers) ────────────────────────────────

function parseFallbackSheet(
  rows: unknown[][],
  detectedCurrency: ReturnType<typeof inferSalesCurrency>,
): ParsedSalesSheet {
  const records: ParsedSalesRecord[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row || !row.some((cell) => String(cell ?? "").trim().length > 0)) continue;

    const recordDate = parseRecordDate(row[0], i);
    const externalId = String(row[0] ?? "").trim() || `row-${i + 1}`;

    const numericValues: number[] = [];
    for (let j = 1; j < row.length; j++) {
      numericValues.push(parseNumericValue(row[j]));
    }

    const totalValue = numericValues.reduce((sum, v) => sum + v, 0);

    const categoryValues: Record<string, number> = {};
    numericValues.forEach((v, idx) => {
      categoryValues[`Column ${idx + 2}`] = v;
    });

    records.push({
      externalId,
      recordDate,
      categoryValues,
      totalValue,
      rawRow: row,
    });
  }

  const categoryNames = records.length > 0 ? Object.keys(records[0].categoryValues) : [];

  return {
    categories: categoryNames,
    totalColumn: null,
    dateColumn: null,
    currencyCode: detectedCurrency?.code ?? null,
    currencySymbol: detectedCurrency?.symbol ?? null,
    currencyDisplayName: detectedCurrency?.displayName ?? null,
    currencySource: detectedCurrency?.source ?? null,
    records,
  };
}
