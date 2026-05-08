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
  covers: number | null;
  foodCostPct: number | null;
  laborCostPct: number | null;
  netProfit: number | null;
  rawRow: unknown[];
  /** Long-format only: product/item name (e.g. "Wireless Earbuds") */
  product: string | null;
  /** Long-format only: sales channel (e.g. "Amazon", "Flipkart") */
  channel: string | null;
  /** Long-format only: product category label (e.g. "Audio", "Peripherals") */
  productCategory: string | null;
};

export type ParsedSalesSheet = {
  categories: string[];
  totalColumn: string | null;
  dateColumn: string | null;
  coversColumn: string | null;
  foodCostColumn: string | null;
  laborCostColumn: string | null;
  netProfitColumn: string | null;
  currencyCode: string | null;
  currencySymbol: string | null;
  currencyDisplayName: string | null;
  currencySource: "cell-value" | "header" | "text" | null;
  /** Detected table layout — wide (column-per-category) or long (row-per-transaction) */
  tableFormat: "wide" | "long";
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

// Covers / units sold (flexible naming across industries)
const COVERS_ALIASES = new Set([
  "covers", "pax", "guests", "guestcount", "headcount", "units",
  "customers", "packs", "noofcovers", "numberofcovers", "guestpax",
  "unitssold", "itemssold", "quantitysold",
]);

// Food / goods cost — stored as percentage (0-100 scale) or actual amount
const FOOD_COST_ALIASES = new Set([
  "foodcost", "foodcostpercent", "foodcosts", "fc", "cogs",
  "costofgoods", "goodsreceived", "materialcost", "ingredients",
  "foodandbeverage", "fbcost", "beveragecost",
]);

// Labour cost — stored as percentage or actual amount
const LABOR_COST_ALIASES = new Set([
  "laborcost", "labourcost", "laborcostpercent", "labourcostpercent",
  "lc", "staffcost", "wagescost", "wages", "salary",
  "employeesalary", "staffexpense", "labourc", "laborcosts", "labourcosts",
]);

// Net profit column (already calculated in the sheet)
const NET_PROFIT_ALIASES = new Set([
  "netprofit", "profit", "np", "netsurplus",
]);

// Product / item name column (long-format sheets: one row per transaction)
const PRODUCT_ALIASES = new Set([
  "product", "productname", "item", "itemname",
  "sku", "productsku", "productcode", "productid",
]);

// Sales channel column (Amazon, Flipkart, Direct, etc.)
const CHANNEL_ALIASES = new Set([
  "channel", "saleschannel", "platform", "marketplace",
  "salesplatform", "channelname", "outlet", "storetype",
]);

// Product-category label column (Audio, Peripherals, etc.) — text, not revenue
const PRODUCT_CATEGORY_ALIASES = new Set([
  "category", "productcategory", "itemcategory", "type",
  "segment", "producttype", "productgroup",
]);

const SKIP_ALIASES = new Set([
  ...ID_ALIASES,
  "notes",
  "comment",
  "comments",
  "description",
  "remark",
  "remarks",
  // Average spend is a derived KPI, not a revenue or cost figure
  "avgspend",
  "averagespend",
  "avgcheck",
  "averagecheck",
  // These are meaningful but calculated; skip from category revenue
  "costpercent",
  "costpercentage",
  "margin",
  "marginpercent",
  "grossprofit",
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
  role: "date" | "id" | "total" | "category" | "covers" | "foodcost" | "laborcost" | "netprofit" | "skip" | "product" | "channel" | "productcategory";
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
    } else if (COVERS_ALIASES.has(normalized)) {
      role = "covers";
    } else if (FOOD_COST_ALIASES.has(normalized)) {
      role = "foodcost";
    } else if (LABOR_COST_ALIASES.has(normalized)) {
      role = "laborcost";
    } else if (NET_PROFIT_ALIASES.has(normalized)) {
      role = "netprofit";
    } else if (PRODUCT_ALIASES.has(normalized)) {
      role = "product";
    } else if (CHANNEL_ALIASES.has(normalized)) {
      role = "channel";
    } else if (PRODUCT_CATEGORY_ALIASES.has(normalized)) {
      role = "productcategory";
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

// ── Sheet identity validator ──────────────────────────────────────────

/**
 * Returns true when `rows` look like a sales/revenue sheet:
 *   - a detectable header row exists (scoreHeaderRow ≥ 3), AND
 *   - that header row contains at least one date-like column, AND
 *   - at least one revenue/category column
 *
 * Used by the sync layer to reject the wrong tab (e.g. a Product Catalog)
 * that a public CSV export may return when no `gid` is embedded in the URL.
 */
export function hasSalesHeaders(rows: unknown[][]): boolean {
  if (rows.length < 2) return false;
  const detection = detectHeaderRow(rows);
  if (!detection.hasHeaders) return false;
  const hasDate = detection.columns.some((c) => c.role === "date");
  // Accept wide-format (explicit revenue col) OR long-format (product col implies transactions)
  const hasRevenue = detection.columns.some(
    (c) => c.role === "category" || c.role === "total" || c.role === "product",
  );
  return hasDate && hasRevenue;
}

// ── Main parser ───────────────────────────────────────────────────────

export function parseSalesSheet(rows: unknown[][]): ParsedSalesSheet {
  const detectedCurrency = inferSalesCurrency(rows);

  if (!rows.length) {
    return {
      categories: [],
      totalColumn: null,
      dateColumn: null,
      coversColumn: null,
      foodCostColumn: null,
      laborCostColumn: null,
      netProfitColumn: null,
      currencyCode: detectedCurrency?.code ?? null,
      currencySymbol: detectedCurrency?.symbol ?? null,
      currencyDisplayName: detectedCurrency?.displayName ?? null,
      currencySource: detectedCurrency?.source ?? null,
      tableFormat: "wide",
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
      coversColumn: null,
      foodCostColumn: null,
      laborCostColumn: null,
      netProfitColumn: null,
      currencyCode: detectedCurrency?.code ?? null,
      currencySymbol: detectedCurrency?.symbol ?? null,
      currencyDisplayName: detectedCurrency?.displayName ?? null,
      currencySource: detectedCurrency?.source ?? null,
      tableFormat: "wide",
      records: [],
    };
  }

  // ── Long-format detection: if the header row has a product or channel column,
  //    this is a row-per-transaction sheet, not a column-per-category sheet.
  const hasProductCol = detection.columns.some((c) => c.role === "product");
  const hasChannelCol = detection.columns.some((c) => c.role === "channel");
  if (hasProductCol || hasChannelCol) {
    return parseLongFormatSheet(detection, dataStartIndex, dataRows, detectedCurrency);
  }

  // Re-validate category columns against actual data
  const columns = verifyCategoryColumnsAreNumeric(detection.columns, dataRows);

  const dateCol = columns.find((c) => c.role === "date") ?? null;
  const idCol = columns.find((c) => c.role === "id") ?? null;
  const totalCol = columns.find((c) => c.role === "total") ?? null;
  const coversCol = columns.find((c) => c.role === "covers") ?? null;
  const foodCostCol = columns.find((c) => c.role === "foodcost") ?? null;
  const laborCostCol = columns.find((c) => c.role === "laborcost") ?? null;
  const netProfitCol = columns.find((c) => c.role === "netprofit") ?? null;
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

    // Extract operational/cost fields — stored separately, NOT as revenue categories
    const coversRaw = coversCol ? parseNumericValue(row[coversCol.index]) : null;
    const covers = coversRaw !== null && coversRaw > 0 ? coversRaw : null;

    const foodCostRaw = foodCostCol ? parseNumericValue(row[foodCostCol.index]) : null;
    const foodCostPct = foodCostRaw !== null && foodCostRaw > 0 ? foodCostRaw : null;

    const laborCostRaw = laborCostCol ? parseNumericValue(row[laborCostCol.index]) : null;
    const laborCostPct = laborCostRaw !== null && laborCostRaw > 0 ? laborCostRaw : null;

    const netProfitRaw = netProfitCol ? parseNumericValue(row[netProfitCol.index]) : null;
    const netProfit = netProfitRaw !== null ? netProfitRaw : null;

    records.push({
      externalId,
      recordDate,
      categoryValues,
      totalValue,
      covers,
      foodCostPct,
      laborCostPct,
      netProfit,
      rawRow: row,
      product: null,
      channel: null,
      productCategory: null,
    });
  }

  return {
    categories: categoryNames,
    totalColumn: totalCol?.originalName ?? null,
    dateColumn: dateCol?.originalName ?? null,
    coversColumn: coversCol?.originalName ?? null,
    foodCostColumn: foodCostCol?.originalName ?? null,
    laborCostColumn: laborCostCol?.originalName ?? null,
    netProfitColumn: netProfitCol?.originalName ?? null,
    currencyCode: detectedCurrency?.code ?? null,
    currencySymbol: detectedCurrency?.symbol ?? null,
    currencyDisplayName: detectedCurrency?.displayName ?? null,
    currencySource: detectedCurrency?.source ?? null,
    tableFormat: "wide",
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
      covers: null,
      foodCostPct: null,
      laborCostPct: null,
      netProfit: null,
      rawRow: row,
      product: null,
      channel: null,
      productCategory: null,
    });
  }

  const categoryNames = records.length > 0 ? Object.keys(records[0].categoryValues) : [];

  return {
    categories: categoryNames,
    totalColumn: null,
    dateColumn: null,
    coversColumn: null,
    foodCostColumn: null,
    laborCostColumn: null,
    netProfitColumn: null,
    currencyCode: detectedCurrency?.code ?? null,
    currencySymbol: detectedCurrency?.symbol ?? null,
    currencyDisplayName: detectedCurrency?.displayName ?? null,
    currencySource: detectedCurrency?.source ?? null,
    tableFormat: "wide",
    records,
  };
}

// ── Long-format parser (row-per-transaction) ───────────────────────────
//
// Handles sheets structured as: Date | Product | Channel | Units | Revenue
// Each row is one (date × product × channel) transaction.
// Produces one ParsedSalesRecord per row; externalId encodes the key dimensions.

function parseLongFormatSheet(
  detection: HeaderDetectionResult,
  dataStartIndex: number,
  dataRows: unknown[][],
  detectedCurrency: ReturnType<typeof inferSalesCurrency>,
): ParsedSalesSheet {
  const cols = detection.columns;

  const dateCol       = cols.find((c) => c.role === "date") ?? null;
  const idCol         = cols.find((c) => c.role === "id") ?? null;
  const productCol    = cols.find((c) => c.role === "product") ?? null;
  const channelCol    = cols.find((c) => c.role === "channel") ?? null;
  const prodCatCol    = cols.find((c) => c.role === "productcategory") ?? null;
  const unitsCol      = cols.find((c) => c.role === "covers") ?? null;
  const totalCol      = cols.find((c) => c.role === "total") ?? null;

  // Fall back to first surviving numeric (category) column when no explicit total
  const numericCols   = cols.filter((c) => c.role === "category");
  const revenueCol    = totalCol ?? numericCols[numericCols.length - 1] ?? null;

  const records: ParsedSalesRecord[] = [];

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i];
    if (!row || !row.some((cell) => String(cell ?? "").trim().length > 0)) continue;

    const recordDate = dateCol
      ? parseRecordDate(row[dateCol.index], i)
      : parseRecordDate(undefined, i);

    const product        = productCol ? String(row[productCol.index] ?? "").trim() || null : null;
    const channel        = channelCol ? String(row[channelCol.index] ?? "").trim() || null : null;
    const productCategory = prodCatCol ? String(row[prodCatCol.index] ?? "").trim() || null : null;

    const unitsSoldRaw  = unitsCol  ? parseNumericValue(row[unitsCol.index])  : null;
    const unitsSold     = unitsSoldRaw !== null && unitsSoldRaw > 0 ? unitsSoldRaw : null;

    const revenue       = revenueCol ? parseNumericValue(row[revenueCol.index]) : 0;

    // Build a unique externalId from the key dimensions.
    // Use the raw cell string (not toISOString()) to avoid timezone rollback when
    // parseRecordDate creates local-midnight Dates in non-UTC environments.
    const rawDateStr = dateCol ? String(row[dateCol.index] ?? "").trim() : "";
    const dateStr    = rawDateStr || recordDate.toISOString().split("T")[0];
    const externalId = idCol
      ? String(row[idCol.index] ?? "").trim() || [dateStr, product, channel].filter(Boolean).join("|")
      : [dateStr, product, channel].filter(Boolean).join("|") || `row-${dataStartIndex + i + 1}`;

    // Use product name (or channel) as the category so existing category-distribution
    // charts automatically show per-product revenue breakdown.
    const categoryValues: Record<string, number> = {};
    const categoryKey = product ?? channel;
    if (categoryKey) categoryValues[categoryKey] = revenue;

    records.push({
      externalId,
      recordDate,
      categoryValues,
      totalValue: revenue,
      covers: unitsSold,
      foodCostPct: null,
      laborCostPct: null,
      netProfit: null,
      rawRow: row,
      product,
      channel,
      productCategory,
    });
  }

  // Derive category list from unique product names (or channels as fallback)
  const categories = [
    ...new Set(records.map((r) => r.product ?? r.channel ?? "").filter(Boolean)),
  ];

  return {
    categories,
    tableFormat: "long",
    totalColumn:    totalCol?.originalName ?? null,
    dateColumn:     dateCol?.originalName  ?? null,
    coversColumn:   unitsCol?.originalName ?? null,
    foodCostColumn: null,
    laborCostColumn: null,
    netProfitColumn: null,
    currencyCode:        detectedCurrency?.code        ?? null,
    currencySymbol:      detectedCurrency?.symbol      ?? null,
    currencyDisplayName: detectedCurrency?.displayName ?? null,
    currencySource:      detectedCurrency?.source      ?? null,
    records,
  };
}
