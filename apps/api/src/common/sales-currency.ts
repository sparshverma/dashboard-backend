export type SupportedSalesCurrency = "USD" | "INR" | "EUR" | "GBP" | "JPY";

export type DetectedSalesCurrency = {
  code: SupportedSalesCurrency;
  symbol: string;
  displayName: string;
  source: "cell-value" | "header" | "text";
};

type CurrencyDescriptor = {
  code: SupportedSalesCurrency;
  symbol: string;
  displayName: string;
  patterns: RegExp[];
};

const CURRENCY_DESCRIPTORS: CurrencyDescriptor[] = [
  {
    code: "INR",
    symbol: "₹",
    displayName: "Indian Rupees",
    patterns: [/\u20b9/u, /\binr\b/i, /\brupees?\b/i, /(^|[^a-z])rs\.?([^a-z]|$)/i],
  },
  {
    code: "USD",
    symbol: "$",
    displayName: "US Dollars",
    patterns: [/\$/u, /\busd\b/i, /\bdollars?\b/i],
  },
  {
    code: "EUR",
    symbol: "€",
    displayName: "Euros",
    patterns: [/\u20ac/u, /\beur\b/i, /\beuros?\b/i],
  },
  {
    code: "GBP",
    symbol: "£",
    displayName: "British Pounds",
    patterns: [/\u00a3/u, /\bgbp\b/i, /\bpounds?\b/i],
  },
  {
    code: "JPY",
    symbol: "¥",
    displayName: "Japanese Yen",
    patterns: [/\u00a5/u, /\bjpy\b/i, /\byen\b/i],
  },
];

function scoreCurrency(text: string): Array<{ descriptor: CurrencyDescriptor; score: number }> {
  if (!text.trim()) return [];

  return CURRENCY_DESCRIPTORS.map((descriptor) => ({
    descriptor,
    score: descriptor.patterns.reduce((sum, pattern) => sum + (pattern.test(text) ? 1 : 0), 0),
  })).filter((entry) => entry.score > 0);
}

export function normalizeSalesCurrencyCode(value: unknown): SupportedSalesCurrency | null {
  const normalized = String(value ?? "").trim().toUpperCase();
  const match = CURRENCY_DESCRIPTORS.find((descriptor) => descriptor.code === normalized);
  return match?.code ?? null;
}

export function getSalesCurrencyDescriptor(code: unknown): Omit<DetectedSalesCurrency, "source"> | null {
  const normalized = normalizeSalesCurrencyCode(code);
  if (!normalized) return null;

  const descriptor = CURRENCY_DESCRIPTORS.find((entry) => entry.code === normalized);
  if (!descriptor) return null;

  return {
    code: descriptor.code,
    symbol: descriptor.symbol,
    displayName: descriptor.displayName,
  };
}

export function inferSalesCurrency(rows: unknown[][]): DetectedSalesCurrency | null {
  const tallies = new Map<SupportedSalesCurrency, { descriptor: CurrencyDescriptor; score: number; source: DetectedSalesCurrency["source"] }>();
  const rowsToInspect = rows.slice(0, 12);

  rowsToInspect.forEach((row, rowIndex) => {
    row.forEach((cell) => {
      const text = String(cell ?? "").trim();
      if (!text) return;

      const scored = scoreCurrency(text);
      if (scored.length === 0) return;

      const source: DetectedSalesCurrency["source"] = rowIndex === 0 ? "header" : /[\d,.]/.test(text) ? "cell-value" : "text";
      scored.forEach(({ descriptor, score }) => {
        const current = tallies.get(descriptor.code) ?? { descriptor, score: 0, source };
        current.score += score;
        if (source === "cell-value") current.source = source;
        tallies.set(descriptor.code, current);
      });
    });
  });

  const winningEntry = [...tallies.values()].sort((left, right) => right.score - left.score)[0];
  if (!winningEntry) return null;

  return {
    code: winningEntry.descriptor.code,
    symbol: winningEntry.descriptor.symbol,
    displayName: winningEntry.descriptor.displayName,
    source: winningEntry.source,
  };
}
