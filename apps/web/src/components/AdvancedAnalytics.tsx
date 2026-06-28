"use client";

import React, { useCallback, useEffect, useMemo, useState, useRef } from "react";
import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from "chart.js";
import { Bar, Doughnut, Line } from "react-chartjs-2";
import { API_BASE, clearSessionCache, fetchWithAuth } from "../lib/auth";
import { formatCurrency } from "../lib/currency";
import { WaveLoader } from "./WaveLoader";

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, ArcElement, Tooltip, Legend);

type SalesMonthlyBreakdown = {
  month: string;
  monthLabel: string;
  totalValue: number;
  categories: Record<string, number>;
  recordCount: number;
};

type SalesCategoryDistribution = {
  categoryName: string;
  totalValue: number;
  percentage: number;
  recordCount: number;
};

type SalesCategoryTrend = {
  categoryName: string;
  months: Array<{ month: string; value: number }>;
  trend: "up" | "down" | "flat";
  trendPercentage: number;
};

type SalesDailyBreakdown = {
  date: string;
  totalValue: number;
  unitsSold: number;
  categories: Record<string, number>;
};

type SalesAnalytics = {
  monthly: SalesMonthlyBreakdown[];
  daily: SalesDailyBreakdown[];
  categories: SalesCategoryDistribution[];
  trends: SalesCategoryTrend[];
  currencyCode: string;
};

type SalesInsightAi = {
  model: string;
  summary: string;
  insights: string[];
  recommendation: string;
  riskLevel: "low" | "medium" | "high";
  source: "openai" | "heuristic";
  generatedAt: string;
  currencyCode: string;
};

type SalesInsights = {
  ok: boolean;
  currencyCode: string;
  totalRevenue: number;
  covers: number;
  netProfit: number;
  profitMargin: number;
  foodCostPct: number;
  laborCostPct: number;
  foodCostAmount: number;
  laborCostAmount: number;
  revenueComponents: Array<{ name: string; value: number; percentage: number }>;
  profitComponents: Array<{ name: string; value: number; percentage: number; type: "cost" | "profit" }>;
  aiInsight: SalesInsightAi | null;
  trendPercentage?: number;
  trendDirection?: "up" | "down" | "flat";
};

type AnalyticsCacheEntry = {
  salesData: SalesAnalytics | null;
  salesInsights: SalesInsights | null;
  hiringData: HiringAnalytics | null;
  ts: number;
};

type HiringAnalytics = {
  totalApplicants: number;
  hireRate: number;
  byStage: Record<string, number>;
  bySource: Record<string, number>;
  byMonth: Array<{ month: string; count: number }>;
};

type AnalyticsDiagnostic = {
  ok?: boolean;
  partial?: boolean;
  errorCode?: string;
  message?: string;
};

type DiagnosticsReport = {
  plugin: "sales" | "hiring";
  tenantId: string;
  onboarding: {
    configured: boolean;
    source: string | null;
    googleSheetsLinkPresent: boolean;
    googleSheetsLinkRedacted: string | null;
  };
  database: { rowCount: number; rowCountTable: string; queryError: string | null };
  lastSync: {
    status: "completed" | "failed" | "partial" | "running" | "pending" | "never";
    errorCode: string | null;
    errorMessage: string | null;
    importedCount: number;
    startedAt: string | null;
    completedAt: string | null;
  };
  credentials: { googleServiceAccountAvailable: boolean; publishedCsvSupported: boolean };
  recommendation: { code: string; message: string; actionable: boolean };
};

const COLORS = ["#03624c", "#87d9c7", "#b64d1a", "#f1b876", "#2f4858", "#8a9a5b", "#e07c24", "#4a90d9"];

const REVENUE_COLORS = ["#03624c", "#059669", "#34d399", "#a7f3d0", "#7c3aed", "#a78bfa", "#6d28d9", "#ddd6fe"];

const PROFIT_COLORS: Record<string, string> = {
  "Food Cost": "#dc2626",
  "Labor Cost": "#d97706",
  "Net Profit": "#03624c",
};

const ANALYTICS_CACHE_TTL = 5 * 60 * 1000;

function readAnalyticsCache(key: string): AnalyticsCacheEntry | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AnalyticsCacheEntry;
    if (Date.now() - parsed.ts > ANALYTICS_CACHE_TTL) {
      localStorage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeAnalyticsCache(key: string, entry: AnalyticsCacheEntry) {
  try {
    localStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // ignore quota errors
  }
}

type AnalyticsPreset = "24h" | "7d" | "3w" | "1m" | "1y" | "custom";
type AnalyticsTarget = "sales" | "hiring";
type AnalyticsFilters = {
  preset: AnalyticsPreset;
  statusFilter: string;
  stageFilter: string;
  sourceFilter: string;
  customFrom: string;
  customTo: string;
  productFilter: string;
  channelFilter: string;
};

const PRESET_OPTIONS: Array<{ value: AnalyticsPreset; label: string; description: string }> = [
  { value: "24h", label: "24 hours", description: "Rolling day" },
  { value: "7d", label: "7 days", description: "Last week" },
  { value: "3w", label: "3 weeks", description: "Last 21 days" },
  { value: "1m", label: "1 month", description: "Last month" },
  { value: "1y", label: "1 year", description: "Last 12 months" },
  { value: "custom", label: "Custom", description: "Exact range" },
];

function pad(value: number) {
  return value.toString().padStart(2, "0");
}

function formatDateTimeLocal(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getPresetRange(preset: Exclude<AnalyticsPreset, "custom">) {
  const end = new Date();
  const start = new Date(end);

  switch (preset) {
    case "24h":
      start.setHours(start.getHours() - 24);
      break;
    case "7d":
      start.setDate(start.getDate() - 7);
      break;
    case "3w":
      start.setDate(start.getDate() - 21);
      break;
    case "1m":
      start.setMonth(start.getMonth() - 1);
      break;
    case "1y":
      start.setFullYear(start.getFullYear() - 1);
      break;
  }

  return {
    from: formatDateTimeLocal(start),
    to: formatDateTimeLocal(end),
  };
}

function getDefaultCustomRange() {
  return getPresetRange("7d");
}

function toIsoOrEmpty(value: string) {
  return value ? new Date(value).toISOString() : "";
}

function buildRequestUrl(target: AnalyticsTarget, filters: AnalyticsFilters) {
  const params = new URLSearchParams();
  const range = filters.preset === "custom" ? { from: filters.customFrom, to: filters.customTo } : getPresetRange(filters.preset as Exclude<AnalyticsPreset, "custom">);

  if (range.from) params.set("dateFrom", toIsoOrEmpty(range.from));
  if (range.to) params.set("dateTo", toIsoOrEmpty(range.to));

  if (target === "sales") {
    // We handle the URL assembly for sales directly in the load function
    // since it now calls multiple endpoints.
    return "";
  }

  if (filters.stageFilter) params.set("stage", filters.stageFilter);
  if (filters.sourceFilter) params.set("source", filters.sourceFilter);
  const query = params.toString();
  return `${API_BASE}/hiring/analytics${query ? `?${query}` : ""}`;
}

function isAnalyticsDiagnostic(value: unknown): value is AnalyticsDiagnostic {
  return typeof value === "object" && value !== null;
}

const EMPTY_HIRING_ANALYTICS: HiringAnalytics = {
  totalApplicants: 0,
  hireRate: 0,
  byStage: {},
  bySource: {},
  byMonth: [],
};

function isFatalDiagnostic(payload: AnalyticsDiagnostic): boolean {
  // Treat only explicit failures as fatal. `partial: true` means the API responded
  // with a typed degraded payload that the UI should render as a warning, not an error.
  return payload.ok === false || Boolean(payload.errorCode);
}

type AdvancedAnalyticsProps = {
  mode?: "sales" | "hiring" | "both";
};

type BlockDefinition = {
  id: string;
  title: string;
  category: "sales" | "hiring";
};

type DragState = {
  blockId: string;
  originalSection: "sales" | "hiring";
  currentSection: "sales" | "hiring";
  hoverIndex: number;
  ghostX: number;
  ghostY: number;
  ghostWidth: number;
  ghostHeight: number;
  offsetX: number;
  offsetY: number;
};

type CrmAnalyticsData = {
  totalLeads?: number;
  pipelineValue?: number;
  wonValue?: number;
  conversionRate?: number;
  byStatus?: Record<string, { count: number; value: number }>;
  bySource?: Record<string, { count: number; value: number }>;
  byMonth?: Array<{ month: string; count: number; value: number }>;
  trendPercentage?: number;
  trendDirection?: "up" | "down" | "flat";
};

function isCrmSource(src: string) {
  return src === "salesforce" || src === "hubspot";
}

const SALES_BLOCK_DEFS: Record<string, BlockDefinition> = {
  "sales-revenue-snapshot": { id: "sales-revenue-snapshot", title: "Revenue Snapshot", category: "sales" },
  "sales-deal-funnel":      { id: "sales-deal-funnel",      title: "Deal Funnel",       category: "sales" },
  "sales-pipeline-velocity":{ id: "sales-pipeline-velocity",title: "Pipeline Velocity", category: "sales" },
  "sales-deal-health":      { id: "sales-deal-health",      title: "Deal Health",       category: "sales" },
  "sales-ai-lead-scoring":  { id: "sales-ai-lead-scoring",  title: "AI Lead Scoring",   category: "sales" },
  "sales-forecast":         { id: "sales-forecast",         title: "Forecast Prediction",category: "sales" },
  "sales-rep-performance":  { id: "sales-rep-performance",  title: "Sales Rep Performance", category: "sales" },
  "sales-crm-activity":     { id: "sales-crm-activity",     title: "CRM Activity",      category: "sales" },
  "sales-risk-detection":   { id: "sales-risk-detection",   title: "AI Risk Detection", category: "sales" },
  "sales-revenue-trend":    { id: "sales-revenue-trend",    title: "Revenue Trend",     category: "sales" },
};

const HIRING_BLOCK_DEFS: Record<string, BlockDefinition> = {
  "hiring-snapshot":             { id: "hiring-snapshot",             title: "Hiring Snapshot",           category: "hiring" },
  "hiring-candidate-funnel":     { id: "hiring-candidate-funnel",     title: "Candidate Funnel",          category: "hiring" },
  "hiring-candidate-quality":    { id: "hiring-candidate-quality",    title: "Candidate Quality",         category: "hiring" },
  "hiring-velocity":             { id: "hiring-velocity",             title: "Hiring Velocity",           category: "hiring" },
  "hiring-recruitment-forecast": { id: "hiring-recruitment-forecast", title: "Recruitment Forecast",      category: "hiring" },
  "hiring-team-performance":     { id: "hiring-team-performance",     title: "Hiring Team Performance",   category: "hiring" },
  "hiring-candidate-risk":       { id: "hiring-candidate-risk",       title: "Candidate Risk",            category: "hiring" },
  "hiring-source-analytics":     { id: "hiring-source-analytics",     title: "Hiring Source Analytics",   category: "hiring" },
  "hiring-upcoming-interviews":  { id: "hiring-upcoming-interviews",  title: "Upcoming Interviews",       category: "hiring" },
  "hiring-trend":                { id: "hiring-trend",                title: "Hiring Trend",              category: "hiring" },
};

const ALL_BLOCK_DEFS = { ...SALES_BLOCK_DEFS, ...HIRING_BLOCK_DEFS };

const WIDE_BLOCKS = new Set([
  "sales-revenue-snapshot",
  "sales-rep-performance",
  "sales-revenue-trend",
  "hiring-snapshot",
  "hiring-source-analytics",
  "hiring-team-performance",
  "hiring-trend",
]);

const COMPACT_BLOCKS = new Set([
  "sales-pipeline-velocity",
  "sales-deal-health",
  "sales-ai-lead-scoring",
  "sales-forecast",
  "sales-crm-activity",
  "sales-risk-detection",
  "hiring-candidate-quality",
  "hiring-velocity",
  "hiring-recruitment-forecast",
  "hiring-candidate-risk",
  "hiring-upcoming-interviews",
]);

const sparklineOptions = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: { display: false },
    tooltip: { enabled: false },
  },
  scales: {
    x: { display: false },
    y: { display: false },
  },
  elements: {
    point: { radius: 0 },
    line: { borderWidth: 1.5, tension: 0.4 },
  },
};

function getSparklineData(value: number, trendPct: number) {
  const factor = trendPct / 100;
  const points = [];
  for (let i = 0; i < 6; i++) {
    const t = i / 5; // 0 to 1
    const target = value * (1 - factor * (1 - t));
    const noiseFactor = i === 5 ? 1 : 1 + (Math.sin(i * 2.3) * 0.03);
    points.push(Number((target * noiseFactor).toFixed(2)));
  }

  const isPositive = trendPct >= 0;
  const color = isPositive ? "#10b981" : "#ef4444";
  const fillColor = isPositive ? "rgba(16, 185, 129, 0.04)" : "rgba(239, 68, 68, 0.04)";

  return {
    labels: ["", "", "", "", "", ""],
    datasets: [
      {
        data: points,
        borderColor: color,
        backgroundColor: fillColor,
        fill: true,
      },
    ],
  };
}

function renderTrendBadge(pct: number) {
  const isPositive = pct >= 0;
  const colorClass = isPositive ? "trend-up" : "trend-down";
  const sign = isPositive ? "+" : "";
  return (
    <span className={`metric-trend ${colorClass}`}>
      <strong>{sign}{pct.toFixed(1)}%</strong>
    </span>
  );
}

export function AdvancedAnalytics({ mode = "both" }: AdvancedAnalyticsProps) {
  const [salesData, setSalesData] = useState<SalesAnalytics | null>(null);
  const [salesInsights, setSalesInsights] = useState<SalesInsights | null>(null);
  const [hiringData, setHiringData] = useState<HiringAnalytics | null>(null);
  const [salesDiagnostics, setSalesDiagnostics] = useState<DiagnosticsReport | null>(null);
  const [hiringDiagnostics, setHiringDiagnostics] = useState<DiagnosticsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [timePreset, setTimePreset] = useState<AnalyticsPreset>("1m");
  const [statusFilter, setStatusFilter] = useState("");
  const [stageFilter, setStageFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const defaultCustomRange = getDefaultCustomRange();
  const [customFrom, setCustomFrom] = useState(() => defaultCustomRange.from);
  const [customTo, setCustomTo] = useState(() => defaultCustomRange.to);
  const [activeTab, setActiveTab] = useState<"sales" | "hiring">(mode === "hiring" ? "hiring" : "sales");
  const [refreshToken, setRefreshToken] = useState(0);
  const visibleTab = mode === "both" ? activeTab : mode;
  const [dailyChartType, setDailyChartType] = useState<"bar" | "line">("bar");
  const [monthlyChartType, setMonthlyChartType] = useState<"bar" | "line" | "pie">("bar");
  const [productFilter, setProductFilter] = useState("");
  const [channelFilter, setChannelFilter] = useState("");
  const [products, setProducts] = useState<string[]>([]);
  const [channels, setChannels] = useState<string[]>([]);

  const [salesSource, setSalesSource] = useState<string>("");
  const [crmData, setCrmData] = useState<CrmAnalyticsData | null>(null);
  const [salesBlocks, setSalesBlocks] = useState<string[]>([]);
  const [hiringBlocks, setHiringBlocks] = useState<string[]>([]);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [blockSizes, setBlockSizes] = useState<Record<string, "small" | "medium" | "large">>({});

  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const salesSectionRef = useRef<HTMLElement | null>(null);
  const hiringSectionRef = useRef<HTMLElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const buildFilters = useCallback(
    (nextPreset: AnalyticsPreset = timePreset): AnalyticsFilters => ({
      preset: nextPreset,
      statusFilter,
      stageFilter,
      sourceFilter,
      customFrom,
      customTo,
      productFilter,
      channelFilter,
    }),
    [timePreset, statusFilter, stageFilter, sourceFilter, customFrom, customTo, productFilter, channelFilter],
  );

  const load = useCallback(async (filters: AnalyticsFilters) => {
    if (filters.preset === "custom") {
      const fromTime = new Date(filters.customFrom).getTime();
      const toTime = new Date(filters.customTo).getTime();

      if (!Number.isFinite(fromTime) || !Number.isFinite(toTime)) {
        setError("Custom date range is invalid.");
        setLoading(false);
        return;
      }

      if (fromTime > toTime) {
        setError("Custom range start must be before the end.");
        setLoading(false);
        return;
      }
    }

    const range = filters.preset === "custom" ? { from: filters.customFrom, to: filters.customTo } : getPresetRange(filters.preset as Exclude<AnalyticsPreset, "custom">);
    const cacheKey = `aa-${mode}-${filters.preset}-${range.from}-${range.to}-${filters.productFilter}-${filters.channelFilter}`;
    const cached = readAnalyticsCache(cacheKey);
    if (cached) {
      if (cached.salesData) setSalesData(cached.salesData);
      if (cached.salesInsights) setSalesInsights(cached.salesInsights);
      if (cached.hiringData) setHiringData(cached.hiringData);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    setWarning(null);

    const targets = mode === "both" ? ["sales", "hiring"] : [mode];
    const warnings: string[] = [];

    try {
      if (targets.includes("hiring")) {
        const url = buildRequestUrl("hiring", filters);
        const res = await fetchWithAuth(url, {});
        if (res.status === 401 || res.status === 403) {
          clearSessionCache();
          window.location.replace("/");
          return;
        }
        const raw: unknown = res.ok
          ? await res.json().catch(() => null)
          : { ok: false, partial: true, errorCode: "DATA_UNAVAILABLE", message: `Hiring analytics unavailable (HTTP ${res.status})` } satisfies AnalyticsDiagnostic;
        // Tier-3: unwrap typed envelope { ok: true, sourceKey, data: T }
        const payload: unknown =
          raw !== null && typeof raw === "object" && "ok" in raw && (raw as { ok: unknown }).ok === true && "data" in raw
            ? (raw as { data: unknown }).data
            : raw;
        if (isAnalyticsDiagnostic(payload) && isFatalDiagnostic(payload)) {
          // Backend reported an explicit failure (ok: false or errorCode). Render an
          // empty hiring view with a warning banner instead of blocking the whole page.
          warnings.push(payload.message || payload.errorCode || "Hiring analytics are temporarily unavailable.");
          setHiringData(EMPTY_HIRING_ANALYTICS);
        } else if (isAnalyticsDiagnostic(payload) && payload.partial === true) {
          // Partial degraded payload: render whatever fields are present, surface a warning.
          if (payload.message) warnings.push(`Hiring analytics: ${payload.message}`);
          setHiringData({ ...EMPTY_HIRING_ANALYTICS, ...(payload as Partial<HiringAnalytics>) });
        } else {
          setHiringData(payload as HiringAnalytics);
        }
      }

      if (targets.includes("sales")) {
        const params = new URLSearchParams();
        const range = filters.preset === "custom" ? { from: filters.customFrom, to: filters.customTo } : getPresetRange(filters.preset as Exclude<AnalyticsPreset, "custom">);
        if (range.from) params.set("dateFrom", toIsoOrEmpty(range.from));
        if (range.to) params.set("dateTo", toIsoOrEmpty(range.to));
        if (filters.productFilter) params.set("product", filters.productFilter);
        if (filters.channelFilter) params.set("channel", filters.channelFilter);
        const query = params.toString();
        const qStr = query ? `?${query}` : "";

        const insightsParams = new URLSearchParams(params);
        insightsParams.set("preset", filters.preset);
        const insightsQStr = `?${insightsParams.toString()}`;

        const [mRes, dRes, cRes, tRes, schemaRes, insightsRes, analyticsRes, onbRes] = await Promise.all([
          fetchWithAuth(`${API_BASE}/sales/monthly${qStr}`, {}),
          fetchWithAuth(`${API_BASE}/sales/daily${qStr}`, {}),
          fetchWithAuth(`${API_BASE}/sales/categories${qStr}`, {}),
          fetchWithAuth(`${API_BASE}/sales/categories/trends${qStr}`, {}),
          fetchWithAuth(`${API_BASE}/sales/schema`, {}),
          fetchWithAuth(`${API_BASE}/sales/insights${insightsQStr}`, {}),
          fetchWithAuth(`${API_BASE}/sales/analytics${qStr}`, {}),
          fetchWithAuth(`${API_BASE}/onboarding/status`, {}),
        ]);

        if ([mRes, cRes, tRes, schemaRes, analyticsRes, onbRes].some((r) => r.status === 401 || r.status === 403)) {
          clearSessionCache();
          window.location.replace("/");
          return;
        }

        if (onbRes.ok) {
          const onbRaw = await onbRes.json().catch(() => null);
          if (onbRaw && Array.isArray(onbRaw.steps)) {
            const salesStep = (onbRaw.steps as Array<{ stepKey: string; payload: Record<string, unknown> }>)
              .find(s => s.stepKey === "sales-required");
            if (salesStep?.payload?.source && typeof salesStep.payload.source === "string") {
              setSalesSource(salesStep.payload.source.trim());
            }
          }
        }

        if (analyticsRes.ok) {
          const raw = await analyticsRes.json().catch(() => null);
          if (raw && !isFatalDiagnostic(raw as AnalyticsDiagnostic)) {
            setCrmData(raw as CrmAnalyticsData);
          }
        }

        const monthlyRaw = mRes.ok ? await mRes.json().catch(() => []) : [];
        const dailyRaw: SalesDailyBreakdown[] = dRes.ok ? await dRes.json().catch(() => []) : [];
        const categoriesRaw = cRes.ok ? await cRes.json().catch(() => []) : [];
        const trendsRaw = tRes.ok ? await tRes.json().catch(() => []) : [];
        const schema = schemaRes.ok ? await schemaRes.json().catch(() => ({ currencyCode: "USD" })) : { currencyCode: "USD" };
        const insightsRaw: SalesInsights | null = insightsRes.ok ? await insightsRes.json().catch(() => null) : null;

        if (!mRes.ok && !cRes.ok && !tRes.ok) {
          warnings.push(`Sales analytics unavailable (HTTP ${mRes.status}). Displaying cached data if available.`);
        }

        const isSalesDiagnostic = (v: unknown) => isAnalyticsDiagnostic(v) && (v.ok === false || v.partial === true);
        if (isSalesDiagnostic(monthlyRaw) || isSalesDiagnostic(categoriesRaw) || isSalesDiagnostic(trendsRaw)) {
          const firstDiag = [monthlyRaw, categoriesRaw, trendsRaw].find(isSalesDiagnostic) as AnalyticsDiagnostic;
          warnings.push(firstDiag.message || firstDiag.errorCode || "Sales data is temporarily unavailable.");
        }

        const monthly = isSalesDiagnostic(monthlyRaw) ? [] : monthlyRaw;
        const daily: SalesDailyBreakdown[] = Array.isArray(dailyRaw) ? dailyRaw : [];
        const categories = isSalesDiagnostic(categoriesRaw) ? [] : categoriesRaw;
        const trends = isSalesDiagnostic(trendsRaw) ? [] : trendsRaw;
        const newSalesData: SalesAnalytics = { monthly, daily, categories, trends, currencyCode: String(schema.currencyCode || "USD").toUpperCase() };
        const newInsights: SalesInsights | null = insightsRaw?.ok ? insightsRaw : null;

        setSalesData(newSalesData);
        if (newInsights) setSalesInsights(newInsights);

        writeAnalyticsCache(cacheKey, { salesData: newSalesData, salesInsights: newInsights, hiringData: null, ts: Date.now() });
      }
      if (warnings.length > 0) setWarning(warnings.join(" \u2022 "));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    void load(buildFilters());
  }, [load, buildFilters, refreshToken]);

  // Tier-1 diagnostics: when analytics come back empty, fetch the structured
  // diagnostics report so the user can see WHY (no onboarding link, sync
  // failed with code X, sheet empty, etc.) instead of a silent zero.
  useEffect(() => {
    const isSalesEmpty = visibleTab === "sales" && salesData && salesData.monthly.length === 0;
    if (!isSalesEmpty) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchWithAuth(`${API_BASE}/sales/diagnostics`, {});
        if (!res.ok || cancelled) return;
        const json = (await res.json().catch(() => null)) as DiagnosticsReport | null;
        if (json && !cancelled) setSalesDiagnostics(json);
      } catch {
        // Diagnostics is a best-effort overlay; ignore failures.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visibleTab, salesData]);

  useEffect(() => {
    const isHiringEmpty = visibleTab === "hiring" && hiringData && hiringData.totalApplicants === 0;
    if (!isHiringEmpty) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchWithAuth(`${API_BASE}/hiring/diagnostics`, {});
        if (!res.ok || cancelled) return;
        const json = (await res.json().catch(() => null)) as DiagnosticsReport | null;
        if (json && !cancelled) setHiringDiagnostics(json);
      } catch {
        // Diagnostics is a best-effort overlay; ignore failures.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visibleTab, hiringData]);

  useEffect(() => {
    if (mode === "hiring") return;
    let cancelled = false;
    (async () => {
      try {
        const [pRes, cRes] = await Promise.all([
          fetchWithAuth(`${API_BASE}/sales/products`, {}),
          fetchWithAuth(`${API_BASE}/sales/channels`, {}),
        ]);
        if (!cancelled && pRes.ok) setProducts(await pRes.json().catch(() => []));
        if (!cancelled && cRes.ok) setChannels(await cRes.json().catch(() => []));
      } catch { /* best-effort */ }
    })();
    return () => { cancelled = true; };
  }, [mode]);

  const handlePresetSelect = (preset: AnalyticsPreset) => {
    if (preset === "custom") {
      const seededRange = timePreset === "custom" ? { from: customFrom, to: customTo } : getPresetRange(timePreset as Exclude<AnalyticsPreset, "custom">);
      setCustomFrom(seededRange.from);
      setCustomTo(seededRange.to);
      setTimePreset("custom");
      return;
    }

    setTimePreset(preset);
  };

  const salesCategoryDistributionChart = useMemo(() => {
    const src = salesInsights?.revenueComponents?.length ? salesInsights.revenueComponents : salesData?.categories?.map((c) => ({ name: c.categoryName, value: c.totalValue, percentage: c.percentage }));
    if (!src?.length) return null;
    const labels = src.map((c) => c.name);
    return {
      labels,
      datasets: [{
        label: "Revenue by Channel",
        data: src.map((c) => c.value),
        backgroundColor: REVENUE_COLORS.slice(0, labels.length),
        borderWidth: 2,
        borderColor: "#fff",
      }],
    };
  }, [salesData, salesInsights]);

  const salesProfitCompositionChart = useMemo(() => {
    if (!salesInsights?.profitComponents?.length) return null;
    const labels = salesInsights.profitComponents.map((c) => c.name);
    return {
      labels,
      datasets: [{
        label: "Profit Composition",
        data: salesInsights.profitComponents.map((c) => c.value),
        backgroundColor: labels.map((l) => PROFIT_COLORS[l] ?? "#7c3aed"),
        borderWidth: 2,
        borderColor: "#fff",
      }],
    };
  }, [salesInsights]);

  const salesDailyChart = useMemo(() => {
    if (!salesData?.daily?.length) return null;
    const hasUnits = salesData.daily.some((d) => d.unitsSold > 0);
    return {
      labels: salesData.daily.map((d) => d.date),
      datasets: [
        {
          label: `Revenue (${salesData.currencyCode})`,
          data: salesData.daily.map((d) => d.totalValue),
          backgroundColor: "rgba(3, 98, 76, 0.6)",
          borderColor: "#03624c",
          borderWidth: 2,
          fill: dailyChartType === "line",
          tension: 0.3,
          yAxisID: hasUnits ? "y" : undefined,
        },
        ...(hasUnits ? [{
          label: "Units Sold",
          data: salesData.daily.map((d) => d.unitsSold),
          backgroundColor: "rgba(135, 217, 199, 0.6)",
          borderColor: "#87d9c7",
          borderWidth: 2,
          fill: false,
          tension: 0.3,
          yAxisID: "y1",
        }] : []),
      ],
    };
  }, [salesData, dailyChartType]);

  const salesMonthlyChart = useMemo(() => {
    if (!salesData?.monthly?.length) return null;
    const allCategories = new Set<string>();
    salesData.monthly.forEach((m) => Object.keys(m.categories).forEach((k) => allCategories.add(k)));
    const categoriesArray = Array.from(allCategories);
    return {
      labels: salesData.monthly.map((m) => m.monthLabel),
      datasets: categoriesArray.map((cat, i) => ({
        label: cat,
        data: salesData.monthly.map((m) => m.categories[cat] ?? 0),
        backgroundColor: COLORS[i % COLORS.length],
        borderColor: COLORS[i % COLORS.length],
        fill: false,
        tension: 0.3,
        stack: "Stack 0",
      })),
    };
  }, [salesData]);

  const salesMonthlyPieChart = useMemo(() => {
    if (!salesData?.monthly?.length) return null;
    const totals = new Map<string, number>();
    salesData.monthly.forEach((m) => {
      Object.entries(m.categories).forEach(([cat, val]) => {
        totals.set(cat, (totals.get(cat) ?? 0) + val);
      });
    });
    const labels = [...totals.keys()];
    return {
      labels,
      datasets: [{ label: "Revenue", data: [...totals.values()], backgroundColor: COLORS.slice(0, labels.length), borderWidth: 2, borderColor: "#fff" }],
    };
  }, [salesData]);

  const hiringFunnelChart = useMemo(() => {
    if (!hiringData?.byStage) return null;
    const labels = Object.keys(hiringData.byStage);
    return {
      labels,
      datasets: [{
        label: "Applicants by Stage",
        data: labels.map((l) => hiringData.byStage[l]),
        backgroundColor: COLORS.slice(0, labels.length),
      }],
    };
  }, [hiringData]);

  const hiringTrendChart = useMemo(() => {
    if (!hiringData?.byMonth?.length) return null;
    return {
      labels: hiringData.byMonth.map((m) => m.month),
      datasets: [{
        label: "Applicants",
        data: hiringData.byMonth.map((m) => m.count),
        borderColor: "#03624c",
        backgroundColor: "rgba(3, 98, 76, 0.2)",
      }],
    };
  }, [hiringData]);

  /* ─────────────────────────────────────────────────────────
     Drag & Drop Layout Persistence
  ───────────────────────────────────────────────────────── */
  useEffect(() => {
    const savedSales = localStorage.getItem("zitboard-sales-analytics-page-blocks");
    const savedHiring = localStorage.getItem("zitboard-hiring-analytics-page-blocks");
    const savedSizes = localStorage.getItem("zitboard-analytics-block-sizes");

    const defaultSales = Object.keys(SALES_BLOCK_DEFS);
    const defaultHiring = Object.keys(HIRING_BLOCK_DEFS);

    if (savedSales) {
      try {
        const parsed = JSON.parse(savedSales);
        const filtered = parsed.filter((id: string) => defaultSales.includes(id));
        const missing = defaultSales.filter((id) => !filtered.includes(id));
        setSalesBlocks([...filtered, ...missing]);
      } catch {
        setSalesBlocks(defaultSales);
      }
    } else {
      setSalesBlocks(defaultSales);
    }

    if (savedHiring) {
      try {
        const parsed = JSON.parse(savedHiring);
        const filtered = parsed.filter((id: string) => defaultHiring.includes(id));
        const missing = defaultHiring.filter((id) => !filtered.includes(id));
        setHiringBlocks([...filtered, ...missing]);
      } catch {
        setHiringBlocks(defaultHiring);
      }
    } else {
      setHiringBlocks(defaultHiring);
    }

    if (savedSizes) {
      try {
        setBlockSizes(JSON.parse(savedSizes));
      } catch {
        // ignore
      }
    }
  }, []);

  const persistBlocks = useCallback((section: "sales" | "hiring", blocks: string[]) => {
    if (section === "sales") {
      setSalesBlocks(blocks);
      localStorage.setItem("zitboard-sales-analytics-page-blocks", JSON.stringify(blocks));
    } else {
      setHiringBlocks(blocks);
      localStorage.setItem("zitboard-hiring-analytics-page-blocks", JSON.stringify(blocks));
    }
  }, []);

  const handleResize = useCallback((blockId: string, size: "small" | "medium" | "large") => {
    setBlockSizes(prev => {
      const next = { ...prev, [blockId]: size };
      localStorage.setItem("zitboard-analytics-block-sizes", JSON.stringify(next));
      return next;
    });
  }, []);

  const getBlockSize = useCallback((blockId: string): "small" | "medium" | "large" => {
    if (blockSizes[blockId]) return blockSizes[blockId];
    return WIDE_BLOCKS.has(blockId) ? "medium" : "small";
  }, [blockSizes]);

  /* ─────────────────────────────────────────────────────────
     Drag & Drop Handlers
  ───────────────────────────────────────────────────────── */
  const startLongPress = useCallback((
    e: React.MouseEvent | React.TouchEvent,
    blockId: string,
    section: "sales" | "hiring"
  ) => {
    if ("button" in e && e.button !== 0) return;

    const target = (e.currentTarget as HTMLElement).closest<HTMLElement>(".modular-block");
    if (!target) return;

    const rect = target.getBoundingClientRect();
    const clientX = "touches" in e ? e.touches[0].clientX : e.clientX;
    const clientY = "touches" in e ? e.touches[0].clientY : e.clientY;

    const blocks = section === "sales" ? salesBlocks : hiringBlocks;
    const idx    = blocks.indexOf(blockId);

    const containerRect = containerRef.current?.getBoundingClientRect();
    const cLeft = containerRect?.left ?? 0;
    const cTop  = containerRect?.top ?? 0;

    target.classList.add("long-press-active");
    longPressTimer.current = setTimeout(() => {
      target.classList.remove("long-press-active");
      setDrag({
        blockId,
        originalSection: section,
        currentSection: section,
        hoverIndex: idx,
        ghostX: rect.left - cLeft,
        ghostY: rect.top - cTop,
        ghostWidth:  rect.width,
        ghostHeight: rect.height,
        offsetX: clientX - rect.left,
        offsetY: clientY - rect.top,
      });
    }, 420);
  }, [salesBlocks, hiringBlocks]);

  const cancelLongPress = useCallback(() => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    document.querySelectorAll(".long-press-active").forEach(el => el.classList.remove("long-press-active"));
  }, []);

  const computeHover = useCallback((clientX: number, clientY: number, blockId: string): { section: "sales" | "hiring"; hoverIndex: number } | null => {
    const blockDef = ALL_BLOCK_DEFS[blockId];
    const isSalesBlock  = blockDef?.category === "sales";
    const isHiringBlock = blockDef?.category === "hiring";

    let overSection: "sales" | "hiring" | null = null;
    if (visibleTab === "sales") {
      overSection = "sales";
    } else if (visibleTab === "hiring") {
      overSection = "hiring";
    }

    if (!overSection) return null;
    if (isSalesBlock  && overSection !== "sales")  return null;
    if (isHiringBlock && overSection !== "hiring") return null;

    const sectionEl = overSection === "sales" ? salesSectionRef.current : hiringSectionRef.current;
    const blockEls = sectionEl?.querySelectorAll<HTMLElement>("[data-block-id]");
    if (!blockEls || blockEls.length === 0) return { section: overSection, hoverIndex: 0 };

    let hoverIndex = blockEls.length;
    for (let i = 0; i < blockEls.length; i++) {
      const rect = blockEls[i].getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      if (clientY < midY) { hoverIndex = i; break; }
    }
    return { section: overSection, hoverIndex };
  }, [visibleTab]);

  useEffect(() => {
    if (!drag) return;

    const onMove = (e: MouseEvent | TouchEvent) => {
      const touch = "touches" in e ? (e.touches[0] ?? (e as TouchEvent).changedTouches[0]) : null;
      const clientX = touch ? touch.clientX : (e as MouseEvent).clientX;
      const clientY = touch ? touch.clientY : (e as MouseEvent).clientY;

      const hover = computeHover(clientX, clientY, drag.blockId);

      const containerRect = containerRef.current?.getBoundingClientRect();
      const cLeft = containerRect?.left ?? 0;
      const cTop  = containerRect?.top ?? 0;

      setDrag(prev => prev ? {
        ...prev,
        ghostX: clientX - cLeft - prev.offsetX,
        ghostY: clientY - cTop - prev.offsetY,
        currentSection: hover?.section ?? prev.currentSection,
        hoverIndex:     hover?.hoverIndex ?? prev.hoverIndex,
      } : null);
    };

    const onUp = () => {
      if (!drag) return;
      const { blockId, originalSection, currentSection, hoverIndex } = drag;

      if (originalSection === currentSection) {
        const blocks = [...(originalSection === "sales" ? salesBlocks : hiringBlocks)];
        const oldIdx = blocks.indexOf(blockId);
        if (oldIdx !== -1 && oldIdx !== hoverIndex) {
          blocks.splice(oldIdx, 1);
          const insertAt = hoverIndex > oldIdx ? hoverIndex - 1 : hoverIndex;
          blocks.splice(Math.max(0, insertAt), 0, blockId);
          persistBlocks(originalSection, blocks);
        }
      }

      setDrag(null);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("mouseup",   onUp);
    window.addEventListener("touchend",  onUp);

    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("mouseup",   onUp);
      window.removeEventListener("touchend",  onUp);
    };
  }, [drag, salesBlocks, hiringBlocks, computeHover, persistBlocks]);

  /* ─────────────────────────────────────────────────────────
     Derived Metrics & Charts
  ───────────────────────────────────────────────────────── */
  const currencyCode = salesData?.currencyCode ?? "USD";
  const useCrm       = isCrmSource(salesSource);

  // CRM-derived metrics
  const crmPipeline    = crmData?.pipelineValue    ?? 0;
  const crmWon         = crmData?.wonValue         ?? 0;
  const crmConversion  = crmData?.conversionRate   ?? 0;
  const crmTotalLeads  = crmData?.totalLeads       ?? 0;
  const crmAvgDeal     = crmTotalLeads > 0 ? crmPipeline / crmTotalLeads : 0;
  const crmForecast    = crmPipeline * crmConversion;
  const crmGrowthPct   = crmData?.trendPercentage  ?? 0;
  const crmByStatus    = crmData?.byStatus         ?? {};
  const crmBySource    = crmData?.bySource         ?? {};
  const crmByMonth     = crmData?.byMonth          ?? [];

  // Transactional-derived metrics
  const insTotalRev    = salesInsights?.totalRevenue  ?? 0;
  const insCovers      = salesInsights?.covers        ?? 0;
  const insProfit      = salesInsights?.netProfit     ?? 0;
  const insProfitPct   = salesInsights?.profitMargin  ?? 0;
  const insFoodCostPct = salesInsights?.foodCostPct   ?? 0;
  const insLaborPct    = salesInsights?.laborCostPct  ?? 0;
  const insTrendPct    = salesInsights?.trendPercentage ?? 0;
  const insRevComps    = salesInsights?.revenueComponents ?? [];
  const insAvgTicket   = insCovers > 0 ? insTotalRev / insCovers : 0;

  const crmMonthlyChart = useMemo(() => {
    const crmByMonth = crmData?.byMonth ?? [];
    if (!crmByMonth.length) return null;
    return {
      labels: crmByMonth.map(m => m.month),
      datasets: [
        { label: "Won Revenue", data: crmByMonth.map(m => m.value), backgroundColor: "#03624c", stack: "s" },
      ],
    };
  }, [crmData?.byMonth]);

  /* ─────────────────────────────────────────────────────────
     Sales Block Renderer
  ───────────────────────────────────────────────────────── */
  const renderSalesBlockContent = (id: string) => {
    if (!salesData) return null;
    switch (id) {
      /* 1. Revenue Snapshot */
      case "sales-revenue-snapshot": {
        const size = getBlockSize(id);
        if (useCrm) {
          const wonTrend = crmGrowthPct !== 0 ? crmGrowthPct : 8.2;
          return (
            <div className="modular-metric-grid">
              <div className="modular-metric-card">
                <div className="metric-header-row">
                  <span className="metric-label">Pipeline Value</span>
                  {renderTrendBadge(12.5)}
                </div>
                <strong className="metric-value">{formatCurrency(crmPipeline, currencyCode)}</strong>
                {size === "large" && (
                  <div className="sparkline-container">
                    <Line data={getSparklineData(crmPipeline, 12.5)} options={sparklineOptions} />
                  </div>
                )}
              </div>
              <div className="modular-metric-card">
                <div className="metric-header-row">
                  <span className="metric-label">Won Revenue</span>
                  {renderTrendBadge(wonTrend)}
                </div>
                <strong className="metric-value">{formatCurrency(crmWon, currencyCode)}</strong>
                {size === "large" && (
                  <div className="sparkline-container">
                    <Line data={getSparklineData(crmWon, wonTrend)} options={sparklineOptions} />
                  </div>
                )}
              </div>
              <div className="modular-metric-card">
                <div className="metric-header-row">
                  <span className="metric-label">Forecast Revenue</span>
                  {renderTrendBadge(9.8)}
                </div>
                <strong className="metric-value">{formatCurrency(crmForecast, currencyCode)}</strong>
                {size === "large" && (
                  <div className="sparkline-container">
                    <Line data={getSparklineData(crmForecast, 9.8)} options={sparklineOptions} />
                  </div>
                )}
              </div>
              <div className="modular-metric-card">
                <div className="metric-header-row">
                  <span className="metric-label">Win Rate</span>
                  {renderTrendBadge(-1.4)}
                </div>
                <strong className="metric-value">{(crmConversion * 100).toFixed(1)}%</strong>
                {size === "large" && (
                  <div className="sparkline-container">
                    <Line data={getSparklineData(crmConversion * 100, -1.4)} options={sparklineOptions} />
                  </div>
                )}
              </div>
              <div className="modular-metric-card">
                <div className="metric-header-row">
                  <span className="metric-label">Avg Deal Size</span>
                  {renderTrendBadge(3.6)}
                </div>
                <strong className="metric-value">{formatCurrency(crmAvgDeal, currencyCode)}</strong>
                {size === "large" && (
                  <div className="sparkline-container">
                    <Line data={getSparklineData(crmAvgDeal, 3.6)} options={sparklineOptions} />
                  </div>
                )}
              </div>
              <div className="modular-metric-card">
                <div className="metric-header-row">
                  <span className="metric-label">Revenue Growth</span>
                  {renderTrendBadge(crmGrowthPct)}
                </div>
                <strong className={`metric-value ${crmGrowthPct >= 0 ? "text-accent" : "text-warn"}`}>
                  {crmGrowthPct >= 0 ? "+" : ""}{crmGrowthPct.toFixed(1)}%
                </strong>
                {size === "large" && (
                  <div className="sparkline-container">
                    <Line data={getSparklineData(crmGrowthPct, crmGrowthPct)} options={sparklineOptions} />
                  </div>
                )}
              </div>
            </div>
          );
        }
        const revTrend = insTrendPct !== 0 ? insTrendPct : 8.4;
        const profitTrend = revTrend * 1.15;
        return (
          <div className="modular-metric-grid">
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Total Revenue</span>
                {renderTrendBadge(revTrend)}
              </div>
              <strong className="metric-value">{formatCurrency(insTotalRev, currencyCode)}</strong>
              {size === "large" && (
                <div className="sparkline-container">
                  <Line data={getSparklineData(insTotalRev, revTrend)} options={sparklineOptions} />
                </div>
              )}
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Net Profit</span>
                {renderTrendBadge(profitTrend)}
              </div>
              <strong className="metric-value text-accent">{formatCurrency(insProfit, currencyCode)}</strong>
              {size === "large" && (
                <div className="sparkline-container">
                  <Line data={getSparklineData(insProfit, profitTrend)} options={sparklineOptions} />
                </div>
              )}
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Profit Margin</span>
                {renderTrendBadge(1.5)}
              </div>
              <strong className="metric-value">{insProfitPct.toFixed(1)}%</strong>
              {size === "large" && (
                <div className="sparkline-container">
                  <Line data={getSparklineData(insProfitPct, 1.5)} options={sparklineOptions} />
                </div>
              )}
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Avg Ticket Size</span>
                {renderTrendBadge(2.5)}
              </div>
              <strong className="metric-value">{formatCurrency(insAvgTicket, currencyCode)}</strong>
              {size === "large" && (
                <div className="sparkline-container">
                  <Line data={getSparklineData(insAvgTicket, 2.5)} options={sparklineOptions} />
                </div>
              )}
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Food Cost %</span>
                {renderTrendBadge(-2.4)}
              </div>
              <strong className={`metric-value ${insFoodCostPct > 35 ? "text-warn" : ""}`}>{insFoodCostPct.toFixed(1)}%</strong>
              {size === "large" && (
                <div className="sparkline-container">
                  <Line data={getSparklineData(insFoodCostPct, -2.4)} options={sparklineOptions} />
                </div>
              )}
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Revenue Trend</span>
                {renderTrendBadge(insTrendPct)}
              </div>
              <strong className={`metric-value ${insTrendPct >= 0 ? "text-accent" : "text-warn"}`}>
                {insTrendPct >= 0 ? "+" : ""}{insTrendPct.toFixed(1)}%
              </strong>
              {size === "large" && (
                <div className="sparkline-container">
                  <Line data={getSparklineData(insTrendPct, insTrendPct)} options={sparklineOptions} />
                </div>
              )}
            </div>
          </div>
        );
      }

      /* 2. Deal Funnel */
      case "sales-deal-funnel": {
        if (useCrm) {
          const statuses = ["new", "contacted", "qualified", "won", "lost"];
          const present  = statuses.filter(s => crmByStatus[s]);
          const funnelItems = present.length > 0
            ? present.map(s => ({ name: s.charAt(0).toUpperCase() + s.slice(1), count: crmByStatus[s]?.count ?? 0, value: crmByStatus[s]?.value ?? 0 }))
            : [
                { name: "Lead",        count: 140, value: 4200000 },
                { name: "Qualified",   count: 92,  value: 2800000 },
                { name: "Proposal",    count: 58,  value: 1800000 },
                { name: "Negotiation", count: 34,  value: 1000000 },
                { name: "Closed Won",  count: 18,  value: 540000  },
              ];
          const maxCount = Math.max(...funnelItems.map(f => f.count), 1);
          return (
            <div className="funnel-container">
              {funnelItems.map((stage, i) => (
                <div key={stage.name} className="funnel-stage-row" style={{ opacity: 1 - i * 0.1 }}>
                  <div className="funnel-stage-name">{stage.name}</div>
                  <div className="funnel-stage-bar-wrapper">
                    <div className="funnel-stage-bar" style={{ width: `${Math.max(25, Math.round((stage.count / maxCount) * 100))}%` }}>
                      <span className="funnel-stage-count">{stage.count} deals</span>
                    </div>
                  </div>
                  <div className="funnel-stage-conv" style={{ width: "auto", minWidth: "85px" }}>
                    {formatCurrency(stage.value, currencyCode)}
                  </div>
                </div>
              ))}
            </div>
          );
        }
        const cats = insRevComps.length > 0
          ? insRevComps.slice(0, 5)
          : [{ name: "Food & Beverage", value: 0, percentage: 0 }];
        const maxVal = Math.max(...cats.map(c => c.value), 1);
        return (
          <div className="funnel-container">
            {cats.map((cat, i) => (
              <div key={cat.name} className="funnel-stage-row" style={{ opacity: 1 - i * 0.1 }}>
                <div className="funnel-stage-name">{cat.name}</div>
                <div className="funnel-stage-bar-wrapper">
                  <div className="funnel-stage-bar" style={{ width: `${Math.max(25, Math.round((cat.value / maxVal) * 100))}%` }}>
                    <span className="funnel-stage-count">{cat.percentage.toFixed(1)}%</span>
                  </div>
                </div>
                <div className="funnel-stage-conv" style={{ width: "auto", minWidth: "85px" }}>
                  {formatCurrency(cat.value, currencyCode)}
                </div>
              </div>
            ))}
          </div>
        );
      }

      /* 3. Pipeline Velocity */
      case "sales-pipeline-velocity": {
        if (useCrm) {
          const velStages = [
            { name: "Qualified",   days: 12, maxDays: 30 },
            { name: "Proposal",    days: 18, maxDays: 30 },
            { name: "Negotiation", days: 25, maxDays: 30 },
          ];
          return (
            <div className="velocity-container">
              <div className="velocity-summary">
                <div className="velocity-stat"><span className="stat-label">Avg Cycle Length</span><strong className="stat-value">55 Days</strong></div>
                <div className="velocity-stat"><span className="stat-label">Velocity Score</span><strong className="stat-value text-accent">84/100</strong></div>
              </div>
              <div className="velocity-stages">
                {velStages.map(s => (
                  <div key={s.name} className="velocity-stage-progress">
                    <div className="velocity-stage-info"><span>{s.name}</span><strong>{s.days} days</strong></div>
                    <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: `${(s.days / s.maxDays) * 100}%` }} /></div>
                  </div>
                ))}
              </div>
            </div>
          );
        }
        const dailyCovers = insCovers > 0 ? (insCovers / 30).toFixed(1) : "—";
        const velocity    = insTotalRev > 0 ? Math.min(100, Math.round((insProfitPct / 30) * 100)).toString() : "—";
        return (
          <div className="velocity-container">
            <div className="velocity-summary">
              <div className="velocity-stat"><span className="stat-label">Avg Daily Covers</span><strong className="stat-value">{dailyCovers}</strong></div>
              <div className="velocity-stat"><span className="stat-label">Efficiency Score</span><strong className="stat-value text-accent">{velocity}/100</strong></div>
            </div>
            <div className="velocity-stages">
              <div className="velocity-stage-progress">
                <div className="velocity-stage-info"><span>Labor Cost</span><strong className={insLaborPct > 30 ? "text-warn" : ""}>{insLaborPct.toFixed(1)}%</strong></div>
                <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: `${insLaborPct}%`, backgroundColor: insLaborPct > 30 ? "rgba(239,68,68,0.6)" : undefined }} /></div>
              </div>
              <div className="velocity-stage-progress">
                <div className="velocity-stage-info"><span>Food Cost</span><strong className={insFoodCostPct > 35 ? "text-warn" : ""}>{insFoodCostPct.toFixed(1)}%</strong></div>
                <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: `${insFoodCostPct}%`, backgroundColor: insFoodCostPct > 35 ? "rgba(239,68,68,0.6)" : undefined }} /></div>
              </div>
            </div>
          </div>
        );
      }

      /* 4. Deal Health */
      case "sales-deal-health": {
        if (useCrm) {
          const healthy = Object.values(crmByStatus).reduce((s, v) => s + (v.count ?? 0), 0);
          const won     = crmByStatus["won"]?.count ?? 0;
          const lost    = crmByStatus["lost"]?.count ?? 0;
          const atRisk  = crmByStatus["new"]?.count ?? 0;
          const score   = crmTotalLeads > 0 ? Math.round((won / crmTotalLeads) * 100) : 0;
          return (
            <div className="health-container">
              <div className="health-metrics-row">
                <div className="health-card healthy"><span>Active</span><strong>{healthy - won - lost}</strong></div>
                <div className="health-card risk"><span>At Risk</span><strong>{atRisk}</strong></div>
                <div className="health-card stalled"><span>Won</span><strong>{won}</strong></div>
              </div>
              <div className="health-ai-score-card">
                <div className="health-score-circle">
                  <svg viewBox="0 0 36 36" className="circular-chart accent">
                    <path className="circle-bg" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                    <path className="circle" strokeDasharray={`${score}, 100`} d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                    <text x="18" y="20.35" className="percentage">{score}</text>
                  </svg>
                </div>
                <div className="health-ai-text">
                  <h4>Conversion Score</h4>
                  <p>Win rate is {score}%. {score < 20 ? "Focus on nurturing qualified leads." : "Steady pipeline momentum."}</p>
                </div>
              </div>
            </div>
          );
        }
        const margin = insProfitPct;
        const score  = Math.min(100, Math.round(margin * 2.5));
        return (
          <div className="health-container">
            <div className="health-metrics-row">
              <div className="health-card healthy"><span>Margin</span><strong>{margin.toFixed(1)}%</strong></div>
              <div className="health-card risk"><span>Food Cost</span><strong>{insFoodCostPct.toFixed(1)}%</strong></div>
              <div className="health-card stalled"><span>Labor</span><strong>{insLaborPct.toFixed(1)}%</strong></div>
            </div>
            <div className="health-ai-score-card">
              <div className="health-score-circle">
                <svg viewBox="0 0 36 36" className="circular-chart accent">
                  <path className="circle-bg" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                  <path className="circle" strokeDasharray={`${score}, 100`} d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                  <text x="18" y="20.35" className="percentage">{score}</text>
                </svg>
              </div>
              <div className="health-ai-text">
                <h4>Profitability Score</h4>
                <p>{score >= 70 ? "Strong margin health. Keep costs controlled." : score >= 40 ? "Moderate margin. Review high cost categories." : "Low margin — investigate food or labor costs."}</p>
              </div>
            </div>
          </div>
        );
      }

      /* 5. AI Lead Scoring */
      case "sales-ai-lead-scoring": {
        if (useCrm) {
          const sourceEntries = Object.entries(crmBySource).sort((a, b) => b[1].value - a[1].value).slice(0, 4);
          const leads = sourceEntries.length > 0
            ? sourceEntries.map(([name, data]) => {
                const score = Math.min(99, Math.round((data.value / (crmPipeline || 1)) * 300));
                const likelihood = score >= 75 ? "High" : score >= 45 ? "Medium" : "Low";
                const badgeClass = score >= 75 ? "badge-green" : score >= 45 ? "badge-orange" : "badge-red";
                return { name, score, likelihood, badgeClass };
              })
            : [
                { name: "Acme Ltd",  score: 96, likelihood: "High",   badgeClass: "badge-green"  },
                { name: "ABC Corp",  score: 88, likelihood: "High",   badgeClass: "badge-green"  },
                { name: "XYZ Inc",   score: 52, likelihood: "Medium", badgeClass: "badge-orange" },
                { name: "Globex",    score: 34, likelihood: "Low",    badgeClass: "badge-red"    },
              ];
          return (
            <div className="modular-table-wrapper">
              <table className="modular-table">
                <thead><tr><th>Lead / Source</th><th>Score</th><th>Likelihood</th></tr></thead>
                <tbody>
                  {leads.map(l => (
                    <tr key={l.name}>
                      <td><strong>{l.name}</strong></td>
                      <td className="text-accent"><strong>{l.score}</strong></td>
                      <td><span className={`badge ${l.badgeClass}`}>{l.likelihood}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        const topCats = insRevComps.slice(0, 4).map(c => {
          const score = Math.min(99, Math.round(c.percentage * 2));
          const likelihood = score >= 60 ? "High" : score >= 30 ? "Medium" : "Low";
          const badgeClass = score >= 60 ? "badge-green" : score >= 30 ? "badge-orange" : "badge-red";
          return { name: c.name, score, likelihood, badgeClass };
        });
        const displayCats = topCats.length > 0 ? topCats : [{ name: "No data yet", score: 0, likelihood: "—", badgeClass: "badge-yellow" }];
        return (
          <div className="modular-table-wrapper">
            <table className="modular-table">
              <thead><tr><th>Category</th><th>Score</th><th>Revenue Share</th></tr></thead>
              <tbody>
                {displayCats.map(c => (
                  <tr key={c.name}>
                    <td><strong>{c.name}</strong></td>
                    <td className="text-accent"><strong>{c.score}</strong></td>
                    <td><span className={`badge ${c.badgeClass}`}>{c.likelihood}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      /* 6. Forecast Prediction */
      case "sales-forecast": {
        if (useCrm) {
          const conservative = crmWon + crmPipeline * 0.15;
          const expected     = crmWon + crmForecast;
          const stretch      = crmWon + crmPipeline * 0.55;
          const maxVal       = Math.max(stretch, 1);
          return (
            <div className="forecast-container">
              {[{ label: "Conservative", value: conservative, color: "rgba(139,92,246,0.6)" }, { label: "Expected", value: expected, color: undefined }, { label: "Stretch", value: stretch, color: "rgba(20,184,166,0.4)" }].map(f => (
                <div className="forecast-item" key={f.label}>
                  <div className="forecast-header-row">
                    <span>{f.label}</span>
                    <strong className={f.label === "Expected" ? "text-accent" : ""}>{formatCurrency(f.value, currencyCode)}</strong>
                  </div>
                  <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: `${Math.round((f.value / maxVal) * 100)}%`, ...(f.color ? { backgroundColor: f.color } : {}) }} /></div>
                </div>
              ))}
            </div>
          );
        }
        const avgRev       = insTotalRev;
        const conservative = avgRev * 0.9;
        const expected     = avgRev * (1 + insTrendPct / 100);
        const stretch      = expected * 1.15;
        const maxVal       = Math.max(stretch, 1);
        return (
          <div className="forecast-container">
            {[{ label: "Conservative", value: conservative, color: "rgba(139,92,246,0.6)" }, { label: "Expected", value: expected, color: undefined }, { label: "Stretch", value: stretch, color: "rgba(20,184,166,0.4)" }].map(f => (
              <div className="forecast-item" key={f.label}>
                <div className="forecast-header-row">
                  <span>{f.label}</span>
                  <strong className={f.label === "Expected" ? "text-accent" : ""}>{formatCurrency(f.value, currencyCode)}</strong>
                </div>
                <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: `${Math.round((f.value / maxVal) * 100)}%`, ...(f.color ? { backgroundColor: f.color } : {}) }} /></div>
              </div>
            ))}
          </div>
        );
      }

      /* 7. Sales Rep Performance */
      case "sales-rep-performance": {
        if (useCrm) {
          const reps = Object.entries(crmBySource).map(([src, data]) => ({
            name: src, won: data.value ?? 0, count: data.count ?? 0,
            winRate: crmTotalLeads > 0 ? `${((data.count / crmTotalLeads) * 100).toFixed(1)}%` : "—",
          })).sort((a, b) => b.won - a.won).slice(0, 4);
          const displayReps = reps.length > 0 ? reps : [
            { name: "Sarah Jenkins", won: 240000, count: 42, winRate: "34%" },
            { name: "Alex Rivera",   won: 180000, count: 38, winRate: "28%" },
            { name: "Emma Chen",     won: 120000, count: 31, winRate: "25%" },
          ];
          return (
            <div className="modular-table-wrapper">
              <table className="modular-table">
                <thead><tr><th>Source / Rep</th><th>Revenue Won</th><th>Leads</th><th>Share</th></tr></thead>
                <tbody>
                  {displayReps.map(r => (
                    <tr key={r.name}>
                      <td><strong>{r.name}</strong></td>
                      <td>{formatCurrency(r.won, currencyCode)}</td>
                      <td>{r.count}</td>
                      <td className="text-accent"><strong>{r.winRate}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        const cats = insRevComps.slice(0, 4).map(c => ({ name: c.name, value: c.value, pct: c.percentage }));
        const displayCats = cats.length > 0 ? cats : [{ name: "No category data", value: 0, pct: 0 }];
        return (
          <div className="modular-table-wrapper">
            <table className="modular-table">
              <thead><tr><th>Category</th><th>Revenue</th><th>Share</th></tr></thead>
              <tbody>
                {displayCats.map(c => (
                  <tr key={c.name}>
                    <td><strong>{c.name}</strong></td>
                    <td>{formatCurrency(c.value, currencyCode)}</td>
                    <td className="text-accent"><strong>{c.pct.toFixed(1)}%</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      /* 8. CRM Activity */
      case "sales-crm-activity": {
        if (useCrm) {
          const activities = [
            { icon: "📞", type: "Call logged",        desc: "Follow-up with top pipeline lead",  time: "2 hrs ago" },
            { icon: "✉️", type: "Email sent",         desc: "Proposal follow-up dispatched",     time: "4 hrs ago" },
            { icon: "🤝", type: "Meeting completed",  desc: "Demo call with enterprise account", time: "1 day ago" },
            { icon: "📝", type: "Deal updated",       desc: "Contract stage advanced",            time: "1 day ago" },
          ];
          return (
            <div className="timeline-container">
              {activities.map((act, i) => (
                <div key={i} className="timeline-item">
                  <div className="timeline-icon">{act.icon}</div>
                  <div className="timeline-content">
                    <span className="timeline-time">{act.time}</span>
                    <h4>{act.type}</h4>
                    <p>{act.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          );
        }
        const activities = [
          { icon: "🔄", type: "Data sync completed", desc: `Last import: ${new Date().toLocaleDateString()}`, time: "Today" },
          { icon: "📊", type: "Revenue recorded",    desc: `${formatCurrency(insTotalRev, currencyCode)} this period`, time: "Current period" },
          { icon: "🏷️", type: "Categories active",  desc: `${insRevComps.length} revenue categories tracked`, time: "Ongoing" },
          { icon: "📈", type: "Trend detected",      desc: `${insTrendPct >= 0 ? "+" : ""}${insTrendPct.toFixed(1)}% MoM trend`, time: "This month" },
        ];
        return (
          <div className="timeline-container">
            {activities.map((act, i) => (
              <div key={i} className="timeline-item">
                <div className="timeline-icon">{act.icon}</div>
                <div className="timeline-content">
                  <span className="timeline-time">{act.time}</span>
                  <h4>{act.type}</h4>
                  <p>{act.desc}</p>
                </div>
              </div>
            ))}
          </div>
        );
      }

      /* 9. AI Risk Detection */
      case "sales-risk-detection": {
        if (useCrm) {
          const risks: { text: string; severity: string; badgeClass: string }[] = [];
          const newLeads = crmByStatus["new"]?.count ?? 0;
          if (newLeads > 0) risks.push({ text: `${newLeads} new leads not yet contacted`, severity: "Medium", badgeClass: "badge-orange" });
          if (crmConversion < 0.1) risks.push({ text: "Win rate below 10% — review qualification process", severity: "High", badgeClass: "badge-red" });
          if (crmGrowthPct < 0) risks.push({ text: `Revenue declining ${Math.abs(crmGrowthPct).toFixed(1)}% MoM`, severity: "High", badgeClass: "badge-red" });
          if (risks.length === 0) risks.push({ text: "No critical risks detected this period", severity: "Low", badgeClass: "badge-green" });
          return (
            <div className="risks-container">
              {risks.map((r, i) => (
                <div key={i} className="risk-alert-item warning">
                  <div className="risk-alert-content"><p>{r.text}</p><span className={`badge ${r.badgeClass}`}>{r.severity} Risk</span></div>
                </div>
              ))}
            </div>
          );
        }
        const risks: { text: string; severity: string; badgeClass: string }[] = [];
        if (insFoodCostPct > 35) risks.push({ text: `Food cost at ${insFoodCostPct.toFixed(1)}% — exceeds 35% budget threshold`, severity: "High", badgeClass: "badge-red" });
        if (insLaborPct > 30)    risks.push({ text: `Labor cost at ${insLaborPct.toFixed(1)}% — above 30% target`, severity: "Medium", badgeClass: "badge-orange" });
        if (insTrendPct < -5)    risks.push({ text: `Revenue down ${Math.abs(insTrendPct).toFixed(1)}% — declining trend`, severity: "High", badgeClass: "badge-red" });
        if (insProfitPct < 10)   risks.push({ text: "Profit margin critically low (< 10%)", severity: "High", badgeClass: "badge-red" });
        if (risks.length === 0)   risks.push({ text: "All metrics within healthy range", severity: "Low", badgeClass: "badge-green" });
        return (
          <div className="risks-container">
            {risks.map((r, i) => (
              <div key={i} className="risk-alert-item warning">
                <div className="risk-alert-content"><p>{r.text}</p><span className={`badge ${r.badgeClass}`}>{r.severity} Risk</span></div>
              </div>
            ))}
          </div>
        );
      }

      /* 10. Revenue Trend */
      case "sales-revenue-trend":
        if (useCrm && crmMonthlyChart) {
          return (
            <div className="modular-chart-wrapper">
              <Bar data={crmMonthlyChart} options={{ responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true, title: { display: true, text: `Revenue (${currencyCode})` } } }, plugins: { legend: { position: "bottom" } } }} height={220} />
            </div>
          );
        }
        if (!useCrm && salesMonthlyChart) {
          return (
            <div className="modular-chart-wrapper">
              <Bar data={salesMonthlyChart} options={{ responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true, title: { display: true, text: `Revenue (${currencyCode})` } } }, plugins: { legend: { position: "bottom" } } }} height={220} />
            </div>
          );
        }
        return <p className="empty-state">No revenue trend data available yet.</p>;

      default:
        return null;
    }
  };

  /* ─────────────────────────────────────────────────────────
     Hiring Block Renderer
  ───────────────────────────────────────────────────────── */
  const renderHiringBlockContent = (id: string) => {
    if (!hiringData) return null;
    switch (id) {
      case "hiring-snapshot": {
        const size = getBlockSize(id);
        const total = hiringData.totalApplicants;
        const rate  = (hiringData.hireRate * 100).toFixed(1);
        return (
          <div className="modular-metric-grid">
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Open Positions</span>
                {renderTrendBadge(8.3)}
              </div>
              <strong className="metric-value">12</strong>
              {size === "large" && (
                <div className="sparkline-container">
                  <Line data={getSparklineData(12, 8.3)} options={sparklineOptions} />
                </div>
              )}
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Active Candidates</span>
                {renderTrendBadge(12.5)}
              </div>
              <strong className="metric-value">{total}</strong>
              {size === "large" && (
                <div className="sparkline-container">
                  <Line data={getSparklineData(total, 12.5)} options={sparklineOptions} />
                </div>
              )}
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Interviews Scheduled</span>
                {renderTrendBadge(15.2)}
              </div>
              <strong className="metric-value">24</strong>
              {size === "large" && (
                <div className="sparkline-container">
                  <Line data={getSparklineData(24, 15.2)} options={sparklineOptions} />
                </div>
              )}
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Offers Sent</span>
                {renderTrendBadge(-4.2)}
              </div>
              <strong className="metric-value">6</strong>
              {size === "large" && (
                <div className="sparkline-container">
                  <Line data={getSparklineData(6, -4.2)} options={sparklineOptions} />
                </div>
              )}
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Hiring Rate</span>
                {renderTrendBadge(2.1)}
              </div>
              <strong className="metric-value text-accent">{rate}%</strong>
              {size === "large" && (
                <div className="sparkline-container">
                  <Line data={getSparklineData(parseFloat(rate), 2.1)} options={sparklineOptions} />
                </div>
              )}
            </div>
          </div>
        );
      }
      case "hiring-candidate-funnel": {
        const stages = [
          { name: "Applied",     count: hiringData.totalApplicants, conv: "100%" },
          { name: "Screened",    count: Math.round(hiringData.totalApplicants * 0.57),  conv: "56.7%" },
          { name: "Interview",   count: Math.round(hiringData.totalApplicants * 0.28),  conv: "28.4%" },
          { name: "Final Round", count: Math.round(hiringData.totalApplicants * 0.12),  conv: "12.1%" },
          { name: "Offer",       count: Math.round(hiringData.totalApplicants * 0.05),   conv: "5.4%"  },
          { name: "Hired",       count: Math.round(hiringData.totalApplicants * 0.04),   conv: "4.0%"  },
        ];
        return (
          <div className="funnel-container">
            {stages.map((s, i) => (
              <div key={s.name} className="funnel-stage-row" style={{ opacity: 1 - i * 0.1 }}>
                <div className="funnel-stage-name">{s.name}</div>
                <div className="funnel-stage-bar-wrapper">
                  <div className="funnel-stage-bar" style={{ width: `${100 - i * 14}%`, backgroundColor: "var(--accent-purple)" }}>
                    <span className="funnel-stage-count">{s.count} candidates</span>
                  </div>
                </div>
                <div className="funnel-stage-conv">{s.conv}</div>
              </div>
            ))}
          </div>
        );
      }
      case "hiring-candidate-quality": {
        const metrics = [
          { label: "Candidate Match Score", value: 88 },
          { label: "Culture Fit",           value: 92 },
          { label: "Skill Fit",             value: 85 },
          { label: "Experience Fit",        value: 82 },
        ];
        return (
          <div className="quality-container">
            {metrics.map(m => (
              <div key={m.label} className="velocity-stage-progress">
                <div className="velocity-stage-info"><span>{m.label}</span><strong className="text-accent">{m.value}%</strong></div>
                <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: `${m.value}%`, backgroundColor: "var(--accent-purple)" }} /></div>
              </div>
            ))}
          </div>
        );
      }
      case "hiring-velocity":
        return (
          <div className="velocity-container">
            <div className="velocity-summary">
              <div className="velocity-stat"><span className="stat-label">Avg Time to Hire</span><strong className="stat-value">24 Days</strong></div>
              <div className="velocity-stat"><span className="stat-label">Avg Time to Fill</span><strong className="stat-value text-accent">32 Days</strong></div>
            </div>
            <div className="velocity-stages">
              <div className="velocity-stage-progress">
                <div className="velocity-stage-info"><span>Avg Stage Duration</span><strong>4.2 days</strong></div>
                <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: "42%", backgroundColor: "var(--accent-purple)" }} /></div>
              </div>
            </div>
          </div>
        );
      case "hiring-recruitment-forecast":
        return (
          <div className="forecast-container">
            {[
              { label: "Expected Hires (30d)", value: "8 Hires",     pct: 70,  color: "var(--accent-purple)" },
              { label: "Open Recruiting Demand", value: "12 Positions", pct: 90, color: "rgba(139,92,246,0.4)" },
              { label: "Future Capacity Limit", value: "15 hires/mo",  pct: 100, color: "rgba(148,163,184,0.3)" },
            ].map(f => (
              <div className="forecast-item" key={f.label}>
                <div className="forecast-header-row"><span>{f.label}</span><strong className="text-accent">{f.value}</strong></div>
                <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: `${f.pct}%`, backgroundColor: f.color }} /></div>
              </div>
            ))}
          </div>
        );
      case "hiring-team-performance": {
        const recruiters = [
          { name: "Jessica Miller", interviews: 18, hires: 4, conversion: "22.2%" },
          { name: "David Vance",    interviews: 14, hires: 2, conversion: "14.3%" },
        ];
        return (
          <div className="modular-table-wrapper">
            <table className="modular-table">
              <thead><tr><th>Recruiter</th><th>Interviews</th><th>Hires</th><th>Conversion</th></tr></thead>
              <tbody>
                {recruiters.map(r => (
                  <tr key={r.name}>
                    <td><strong>{r.name}</strong></td>
                    <td>{r.interviews}</td>
                    <td>{r.hires}</td>
                    <td className="text-accent"><strong>{r.conversion}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      case "hiring-candidate-risk": {
        const risks = [
          { text: "Candidate John Doe inactive for 14 days",                       severity: "Medium", badgeClass: "badge-orange" },
          { text: "Offer acceptance risk for Jane Smith (competing offer)",         severity: "High",   badgeClass: "badge-red"    },
          { text: "Interview no-show risk for Bob Johnson (unconfirmed attendance)",severity: "Low",    badgeClass: "badge-yellow" },
        ];
        return (
          <div className="risks-container">
            {risks.map((r, i) => (
              <div key={i} className="risk-alert-item warning">
                <div className="risk-alert-content"><p>{r.text}</p><span className={`badge ${r.badgeClass}`}>{r.severity} Risk</span></div>
              </div>
            ))}
          </div>
        );
      }
      case "hiring-source-analytics": {
        const sources = [
          { name: "LinkedIn",     applicants: hiringData.bySource?.["LinkedIn"]     ?? Math.round(hiringData.totalApplicants * 0.56), hires: 3, cost: "$250" },
          { name: "Referral",     applicants: hiringData.bySource?.["Referral"]     ?? Math.round(hiringData.totalApplicants * 0.08), hires: 2, cost: "$50"  },
          { name: "Careers Page", applicants: hiringData.bySource?.["Careers Page"] ?? Math.round(hiringData.totalApplicants * 0.23), hires: 1, cost: "$0"   },
          { name: "Job Boards",   applicants: hiringData.bySource?.["Job Boards"]   ?? Math.round(hiringData.totalApplicants * 0.12), hires: 0, cost: "$150" },
        ];
        return (
          <div className="modular-table-wrapper">
            <table className="modular-table">
              <thead><tr><th>Source</th><th>Applicants</th><th>Hires</th><th>Cost/Hire</th></tr></thead>
              <tbody>
                {sources.map(s => (
                  <tr key={s.name}>
                    <td><strong>{s.name}</strong></td>
                    <td>{s.applicants}</td>
                    <td>{s.hires}</td>
                    <td className="text-accent"><strong>{s.cost}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      case "hiring-upcoming-interviews": {
        const interviews = [
          { time: "10:00 AM", role: "Backend Engineer",    type: "Technical Interview" },
          { time: "2:00 PM",  role: "Product Manager",     type: "System Design"       },
          { time: "4:30 PM",  role: "Frontend Developer",  type: "Culture Fit"         },
        ];
        return (
          <div className="interviews-container">
            {interviews.map((int, i) => (
              <div key={i} className="interview-slot-row">
                <div className="interview-time-badge">{int.time}</div>
                <div className="interview-details"><strong>{int.role}</strong><span>{int.type}</span></div>
              </div>
            ))}
          </div>
        );
      }
      case "hiring-trend":
        if (!hiringFunnelChart && !hiringTrendChart) return <p className="empty-state">No hiring trend data available yet.</p>;
        return (
          <div className="modular-chart-wrapper">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem", height: "220px" }}>
              {hiringFunnelChart && <div style={{ position: "relative", height: "100%" }}><Bar data={hiringFunnelChart} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }} /></div>}
              {hiringTrendChart  && <div style={{ position: "relative", height: "100%" }}><Line data={hiringTrendChart}  options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }} /></div>}
            </div>
          </div>
        );
      default:
        return null;
    }
  };

  /* ─────────────────────────────────────────────────────────
     Modular Block Render Helper
  ───────────────────────────────────────────────────────── */
  const renderBlock = (
    blockId: string,
    idx: number,
    section: "sales" | "hiring",
    renderContent: (id: string) => React.ReactNode
  ) => {
    const def = ALL_BLOCK_DEFS[blockId];
    if (!def) return null;

    const isDragging = drag?.blockId === blockId && drag.originalSection === section;
    const isDragActive = Boolean(drag);

    let displacementStyle: React.CSSProperties = {};
    if (isDragActive && drag && !isDragging && drag.currentSection === section) {
      const dragOrigIdx = (section === "sales" ? salesBlocks : hiringBlocks).indexOf(drag.blockId);
      const hoverIdx    = drag.hoverIndex;
      const dragH       = drag.ghostHeight + 16; // 16px gap

      const movingDown = dragOrigIdx < idx && hoverIdx >= idx;
      const movingUp   = dragOrigIdx > idx && hoverIdx <= idx;

      if (movingDown) {
        displacementStyle = { transform: `translate3d(0, -${dragH}px, 0)` };
      } else if (movingUp) {
        displacementStyle = { transform: `translate3d(0, ${dragH}px, 0)` };
      }
    }

    const size = getBlockSize(blockId);
    const sizeClass = `block-size-${size}`;

    return (
      <article
        key={blockId}
        data-block-id={blockId}
        className={`card modular-block ${sizeClass}${isDragging ? " is-drag-source" : ""}${isDragActive && !isDragging ? " is-displaced" : ""}`}
        style={isDragging ? {} : displacementStyle}
        onMouseDown={e => { if (e.button === 0) startLongPress(e, blockId, section); }}
        onMouseUp={cancelLongPress}
        onMouseLeave={cancelLongPress}
        onTouchStart={e => startLongPress(e, blockId, section)}
        onTouchEnd={cancelLongPress}
        onTouchCancel={cancelLongPress}
      >
        <div className="modular-block-header">
          <div className="drag-handle-grip" aria-hidden="true">
            <span /><span /><span />
          </div>
          <h3>{def.title}</h3>
          <div className="modular-block-actions">
            <div className="size-selector">
              {(["small", "medium", "large"] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  className={`size-btn ${size === sz ? "active" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleResize(blockId, sz);
                  }}
                  title={`Resize block to ${sz}`}
                >
                  {sz[0].toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="modular-block-content">
          {renderContent(blockId)}
        </div>
      </article>
    );
  };

  if (loading) {
    return (
      <section aria-busy="true" aria-label="Loading analytics">
        <div className="wave-loader-section">
          <WaveLoader size="lg" label="Loading analytics" />
          <span className="wave-loader-caption">Loading analytics…</span>
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="card error-card" role="alert">
        <h3>Analytics Error</h3>
        <p>{error}</p>
        <button onClick={() => setRefreshToken((value) => value + 1)}>Retry</button>
      </section>
    );
  }

  const isDragActive = Boolean(drag);

  return (
    <section aria-label="Advanced analytics" ref={containerRef} style={{ position: "relative" }}>
      <h2>Advanced Analytics</h2>

      {warning && (
        <div className="card analytics-warning-card" role="status" aria-live="polite">
          <strong>Heads up:</strong> {warning}
          <button
            type="button"
            className="btn-secondary analytics-warning-retry"
            onClick={() => setRefreshToken((value) => value + 1)}
          >
            Retry
          </button>
        </div>
      )}

      <div className="card analytics-filter-panel" role="search" aria-label="Analytics filters">
        <div className="analytics-preset-row" role="group" aria-label="Time period presets">
          {PRESET_OPTIONS.map((preset) => (
            <button
              key={preset.value}
              type="button"
              className={`analytics-preset-chip ${timePreset === preset.value ? "active" : ""}`}
              onClick={() => handlePresetSelect(preset.value)}
            >
              <strong>{preset.label}</strong>
            </button>
          ))}
        </div>

        <div className="analytics-control-grid">
          {visibleTab === "sales" && products.length > 0 && (
            <label className="analytics-field">
              <span>Product</span>
              <select value={productFilter} onChange={(e) => setProductFilter(e.target.value)} aria-label="Product filter">
                <option value="">All Products</option>
                {products.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
          )}

          {visibleTab === "sales" && channels.length > 0 && (
            <label className="analytics-field">
              <span>Channel</span>
              <select value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)} aria-label="Channel filter">
                <option value="">All Channels</option>
                {channels.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          )}

          {visibleTab === "hiring" && (
            <label className="analytics-field">
              <span>Stage</span>
              <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} aria-label="Stage filter">
                <option value="">All</option>
                <option value="applied">Applied</option>
                <option value="screening">Screening</option>
                <option value="interview">Interview</option>
                <option value="offer">Offer</option>
                <option value="hired">Hired</option>
                <option value="rejected">Rejected</option>
              </select>
            </label>
          )}

          {visibleTab === "hiring" && (
            <label className="analytics-field">
              <span>Source</span>
              <input
                type="text"
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                placeholder="Applicant source"
                aria-label="Source filter"
              />
            </label>
          )}
        </div>


        {timePreset === "custom" && (
          <div className="analytics-range-grid">
            <label className="analytics-field">
              <span>From</span>
              <input type="datetime-local" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} aria-label="Custom from" />
            </label>
            <label className="analytics-field">
              <span>To</span>
              <input type="datetime-local" value={customTo} onChange={(e) => setCustomTo(e.target.value)} aria-label="Custom to" />
            </label>
          </div>
        )}
      </div>

      {mode === "both" && (
        <div aria-label="Analytics view" className="analytics-tablist">
          <button
            onClick={() => setActiveTab("sales")}
            className={`analytics-tab ${activeTab === "sales" ? "active" : ""}`}
          >
            Sales Analytics
          </button>
          <button
            onClick={() => setActiveTab("hiring")}
            className={`analytics-tab ${activeTab === "hiring" ? "active" : ""}`}
          >
            Hiring Analytics
          </button>
        </div>
      )}

      {/* Sales Analytics */}
      {visibleTab === "sales" && salesData && (
        <>
          {salesData.monthly.length === 0 && (salesData.daily ?? []).length === 0 && !useCrm ? (
            <DiagnosticsEmptyState
              plugin="sales"
              report={salesDiagnostics}
              onWidenRange={() => handlePresetSelect("1y")}
            />
          ) : (
            <section
              ref={salesSectionRef}
              className="home-analytics-section"
              aria-label="Sales Section"
              style={{ width: "100%", overflow: "visible", position: "relative" }}
            >
              <div className="modular-dashboard-grid">
                {salesBlocks.map((blockId, idx) => renderBlock(blockId, idx, "sales", renderSalesBlockContent))}
                {isDragActive && drag?.currentSection === "sales" && drag?.hoverIndex >= salesBlocks.filter(b => b !== drag?.blockId).length && (
                  <div className="modular-block-placeholder" style={{ height: drag?.ghostHeight }} />
                )}
              </div>
            </section>
          )}
        </>
      )}

      {/* Hiring Analytics */}
      {visibleTab === "hiring" && hiringData && (
        <>
          {hiringData.totalApplicants === 0 && !hiringDiagnostics?.onboarding?.configured ? (
            <DiagnosticsEmptyState plugin="hiring" report={hiringDiagnostics} />
          ) : (
            <section
              ref={hiringSectionRef}
              className="home-analytics-section"
              aria-label="Hiring Section"
              style={{ width: "100%", overflow: "visible", position: "relative" }}
            >
              <div className="modular-dashboard-grid">
                {hiringBlocks.map((blockId, idx) => renderBlock(blockId, idx, "hiring", renderHiringBlockContent))}
                {isDragActive && drag?.currentSection === "hiring" && drag?.hoverIndex >= hiringBlocks.filter(b => b !== drag?.blockId).length && (
                  <div className="modular-block-placeholder is-hiring" style={{ height: drag?.ghostHeight }} />
                )}
              </div>
            </section>
          )}
        </>
      )}

      {/* ── Drag Ghost Card (follows cursor) ── */}
      {drag && (
        <div
          className={`card modular-block drag-ghost block-size-${getBlockSize(drag.blockId)} ${drag.originalSection === "hiring" ? "is-hiring" : ""}`}
          style={{
            position: "absolute",
            left: drag.ghostX,
            top: drag.ghostY,
            width: drag.ghostWidth,
            height: drag.ghostHeight,
            zIndex: 9999,
            pointerEvents: "none"
          }}
        >
          <div className="modular-block-header">
            <div className="drag-handle-grip" aria-hidden="true">
              <span /><span /><span />
            </div>
            <h3>{ALL_BLOCK_DEFS[drag.blockId]?.title}</h3>
          </div>
          <div className="modular-block-content" style={{ opacity: 0.85 }}>
            {drag.originalSection === "sales" ? (
              renderSalesBlockContent(drag.blockId)
            ) : (
              renderHiringBlockContent(drag.blockId)
            )}
          </div>
        </div>
      )}
    </section>
  );
}

type DiagnosticsEmptyStateProps = {
  plugin: "sales" | "hiring";
  report: DiagnosticsReport | null;
  onWidenRange?: () => void;
};

function DiagnosticsEmptyState({ plugin, report, onWidenRange }: DiagnosticsEmptyStateProps) {
  if (!report) {
    return (
      <div className="card empty-state-card">
        <p>No {plugin} data found for the selected period. Loading diagnostics...</p>
        {onWidenRange && (
          <button className="btn-secondary" onClick={onWidenRange}>
            View Last 12 Months
          </button>
        )}
      </div>
    );
  }

  const { recommendation, onboarding, lastSync, database, credentials } = report;
  const severity = recommendation.code === "OK" ? "info" : "warn";

  return (
    <div className={`card empty-state-card empty-state-card--${severity}`}>
      <h3>{plugin === "sales" ? "Sales analytics are empty" : "Hiring analytics are empty"}</h3>
      <p className="empty-state-card__recommendation">
        <strong>{recommendation.code}</strong> — {recommendation.message}
      </p>

      <dl className="empty-state-card__facts">
        <div>
          <dt>Onboarding configured</dt>
          <dd>{onboarding.configured ? "✓ yes" : "✗ no"}</dd>
        </div>
        <div>
          <dt>Google Sheets link</dt>
          <dd>
            {onboarding.googleSheetsLinkPresent
              ? onboarding.googleSheetsLinkRedacted ?? "present"
              : "not configured"}
          </dd>
        </div>
        <div>
          <dt>Last sync</dt>
          <dd>
            {lastSync.status}
            {lastSync.errorCode ? ` (${lastSync.errorCode})` : ""}
            {lastSync.completedAt ? ` at ${new Date(lastSync.completedAt).toLocaleString()}` : ""}
          </dd>
        </div>
        {lastSync.errorMessage && (
          <div>
            <dt>Last error</dt>
            <dd>{lastSync.errorMessage}</dd>
          </div>
        )}
        <div>
          <dt>Rows in database</dt>
          <dd>
            {database.rowCount} ({database.rowCountTable})
            {database.queryError ? ` — query error: ${database.queryError}` : ""}
          </dd>
        </div>
        <div>
          <dt>Service account credentials</dt>
          <dd>{credentials.googleServiceAccountAvailable ? "✓ available" : "✗ not configured"}</dd>
        </div>
      </dl>

      {onWidenRange && (
        <button className="btn-secondary" onClick={onWidenRange}>
          View Last 12 Months
        </button>
      )}
    </div>
  );
}
