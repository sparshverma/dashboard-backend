export type SalesStatus = "new" | "contacted" | "qualified" | "won" | "lost";

const VALUE_ESTIMATE_MAP: Record<string, number> = {
  low: 1000,
  mid: 5000,
  high: 15000,
};

const SALES_STATUSES: SalesStatus[] = ["new", "contacted", "qualified", "won", "lost"];

export function normalizeSalesHeader(value: unknown): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

export function normalizeSalesValueEstimate(value: unknown): number {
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

export function normalizeSalesStatus(value: unknown): SalesStatus {
  const text = String(value || "").trim().toLowerCase();
  if (SALES_STATUSES.includes(text as SalesStatus)) {
    return text as SalesStatus;
  }

  return "new";
}