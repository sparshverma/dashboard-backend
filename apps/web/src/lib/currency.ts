const KNOWN_CURRENCIES = new Set(["USD", "INR", "EUR", "GBP", "JPY"]);

export function normalizeCurrencyCode(value: unknown, fallback = "USD") {
  const normalized = String(value ?? "")
    .trim()
    .toUpperCase();

  return KNOWN_CURRENCIES.has(normalized) ? normalized : fallback;
}

export function formatCurrency(value: number, currencyCode: unknown, options?: { maximumFractionDigits?: number }) {
  const normalized = normalizeCurrencyCode(currencyCode);

  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: normalized,
      maximumFractionDigits: options?.maximumFractionDigits ?? 0,
    }).format(value);
  } catch {
    return `${normalized} ${Math.round(value).toLocaleString("en-US")}`;
  }
}
