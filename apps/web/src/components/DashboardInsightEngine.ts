export type DashboardInsightContext = {
  salesCurrencyCode?: string;
  salesTrend: {
    totalLeads?: number;
    pipelineValue?: number;
    wonValue?: number;
    trendPercentage?: number;
    trendDirection?: "up" | "down" | "flat";
  } | null;
  salesForecast: {
    forecastRevenue?: number;
    weightedPipelineValue?: number;
    confidenceScore?: number;
    trendPercentage?: number;
    trendDirection?: "up" | "down" | "flat";
  } | null;
  recommendations: {
    salesCurrencyCode?: string;
    analysis?: DashboardInsight;
    topLeads?: Array<{ id: string; score: number; reason: string }>;
    topApplicants?: Array<{ id: string; score: number; reason: string }>;
  } | null;
};

export type DashboardInsight = {
  model: string;
  summary: string;
  highlights: string[];
  actions: string[];
  riskLevel: "low" | "medium" | "high";
};

function formatCurrency(value: number, currencyCode: string) {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currencyCode,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${currencyCode} ${Math.round(value).toLocaleString("en-US")}`;
  }
}

export function buildDashboardInsight(context: DashboardInsightContext): DashboardInsight {
  if (context.recommendations?.analysis) {
    return context.recommendations.analysis;
  }

  const trend = context.salesTrend?.trendPercentage ?? 0;
  const forecastRevenue = context.salesForecast?.forecastRevenue ?? 0;
  const confidenceScore = context.salesForecast?.confidenceScore ?? 0;
  const topLead = context.recommendations?.topLeads?.[0];
  const topApplicant = context.recommendations?.topApplicants?.[0];
  const salesCurrencyCode = context.recommendations?.salesCurrencyCode ?? context.salesCurrencyCode ?? "USD";

  const trendPhrase = trend > 0 ? "accelerating" : trend < 0 ? "cooling" : "stable";
  const momentumPhrase = context.salesForecast?.trendDirection === "up"
    ? "revenue momentum is improving"
    : context.salesForecast?.trendDirection === "down"
      ? "revenue momentum is softening"
      : "revenue momentum is holding steady";

  const riskLevel = confidenceScore >= 70 && trend >= 0 ? "low" : confidenceScore >= 45 ? "medium" : "high";

  const highlights = [
    `Pipeline value is ${formatCurrency(context.salesTrend?.pipelineValue ?? 0, salesCurrencyCode)} with ${formatCurrency(context.salesTrend?.wonValue ?? 0, salesCurrencyCode)} already won.`,
    `Projected revenue is ${formatCurrency(forecastRevenue, salesCurrencyCode)} and ${momentumPhrase}.`,
    topLead ? `Top lead signal is ${topLead.id} at ${(topLead.score * 100).toFixed(0)}% relevance.` : "No lead ranking signal is available yet.",
    topApplicant ? `Top applicant signal is ${topApplicant.id} at ${(topApplicant.score * 100).toFixed(0)}% fit.` : "No applicant ranking signal is available yet.",
  ];

  const actions = [
    trend >= 0 ? "Keep routing attention toward high-score leads." : "Audit stalled opportunities and refresh outbound follow-up.",
    confidenceScore >= 60 ? "Use the forecast in weekly pipeline review." : "Treat the forecast as directional until more signals accumulate.",
    "Review the top recommendations before assigning next-quarter priorities.",
  ];

  const summary = `The sales picture is ${trendPhrase}: ${momentumPhrase}, with forecast revenue at ${formatCurrency(forecastRevenue, salesCurrencyCode)} and confidence at ${confidenceScore.toFixed(0)}%.`;

  return {
    model: "heuristic-insight-v1",
    summary,
    highlights,
    actions,
    riskLevel,
  };
}
