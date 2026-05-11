"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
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

        const [mRes, dRes, cRes, tRes, schemaRes, insightsRes] = await Promise.all([
          fetchWithAuth(`${API_BASE}/sales/monthly${qStr}`, {}),
          fetchWithAuth(`${API_BASE}/sales/daily${qStr}`, {}),
          fetchWithAuth(`${API_BASE}/sales/categories${qStr}`, {}),
          fetchWithAuth(`${API_BASE}/sales/categories/trends${qStr}`, {}),
          fetchWithAuth(`${API_BASE}/sales/schema`, {}),
          fetchWithAuth(`${API_BASE}/sales/insights${insightsQStr}`, {}),
        ]);

        if ([mRes, cRes, tRes, schemaRes].some((r) => r.status === 401 || r.status === 403)) {
          clearSessionCache();
          window.location.replace("/");
          return;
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

  return (
    <section aria-label="Advanced analytics">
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
          {salesData.monthly.length === 0 && (salesData.daily ?? []).length === 0 ? (
            <DiagnosticsEmptyState
              plugin="sales"
              report={salesDiagnostics}
              onWidenRange={() => handlePresetSelect("1y")}
            />
          ) : (
            <>
              {salesInsights?.aiInsight && (
                <div className="card ai-insight-card" role="complementary" aria-label="AI sales insight">
                  <div className="ai-insight-header">
                    <span className="ai-insight-label">✦ AI Insight</span>
                    <span className={`ai-risk-badge ai-risk-badge--${salesInsights.aiInsight.riskLevel}`}>
                      {salesInsights.aiInsight.riskLevel} risk
                    </span>
                  </div>
                  <p className="ai-insight-summary">{salesInsights.aiInsight.summary}</p>
                  <ul className="ai-insight-bullets">
                    {salesInsights.aiInsight.insights.map((ins, i) => (
                      <li key={i}>{ins}</li>
                    ))}
                  </ul>
                  <p className="ai-insight-recommendation">
                    <strong>Recommendation:</strong> {salesInsights.aiInsight.recommendation}
                  </p>
                </div>
              )}

              <div className="metrics-grid">
                <article className="card metric-card">
                  <h3>Total Revenue</h3>
                  <strong>{formatCurrency(salesInsights?.totalRevenue ?? (salesData.monthly.length > 0 ? salesData.monthly.reduce((sum, m) => sum + m.totalValue, 0) : (salesData.daily ?? []).reduce((sum, d) => sum + d.totalValue, 0)), salesData.currencyCode)}</strong>
                </article>
                {(() => {
                  const totalUnits = (salesData.daily ?? []).reduce((s, d) => s + d.unitsSold, 0);
                  const coverCount = salesInsights?.covers ?? 0;
                  const displayUnits = totalUnits > 0 ? totalUnits : coverCount;
                  return displayUnits > 0 ? (
                    <article className="card metric-card">
                      <h3>Units Sold</h3>
                      <strong>{Math.round(displayUnits).toLocaleString()}</strong>
                    </article>
                  ) : null;
                })()}
                {salesInsights && salesInsights.netProfit !== 0 && (
                  <article className="card metric-card">
                    <h3>Net Profit</h3>
                    <strong>{formatCurrency(salesInsights.netProfit, salesData.currencyCode)}</strong>
                    <span className="metric-card__sub">{salesInsights.profitMargin.toFixed(1)}% margin</span>
                  </article>
                )}
                <article className="card metric-card">
                  <h3>Top Channel</h3>
                  <strong>
                    {(salesInsights?.revenueComponents?.[0]?.name) ?? (salesData.categories.length > 0 ? salesData.categories[0].categoryName : "N/A")}
                  </strong>
                </article>
              </div>

              <div className="chart-grid chart-grid--doughnuts">
                {salesCategoryDistributionChart && (
                  <article className="card">
                    <h3>Revenue Composition</h3>
                    <p className="chart-subtitle">Where revenue comes from</p>
                    <Doughnut
                      data={salesCategoryDistributionChart}
                      options={{ plugins: { legend: { position: "bottom" } } }}
                    />
                  </article>
                )}
                {salesProfitCompositionChart && (
                  <article className="card">
                    <h3>Profit Composition</h3>
                    <p className="chart-subtitle">How net profit is calculated</p>
                    <Doughnut
                      data={salesProfitCompositionChart}
                      options={{ plugins: { legend: { position: "bottom" } } }}
                    />
                  </article>
                )}
              </div>

              <div className="chart-grid chart-grid--revenue">
                {salesDailyChart && (
                  <article className="card">
                    <h3>Daily Sales</h3>
                    <p className="chart-subtitle">
                      {[productFilter, channelFilter].filter(Boolean).join(" · ") || "All products & channels"}
                    </p>
                    {dailyChartType === "line" ? (
                      <Line
                        data={salesDailyChart}
                        options={{
                          scales: {
                            y: { title: { display: true, text: `Revenue (${salesData.currencyCode})` } },
                            ...(salesDailyChart.datasets.length > 1 ? { y1: { position: "right" as const, title: { display: true, text: "Units" }, grid: { drawOnChartArea: false } } } : {}),
                          },
                        }}
                      />
                    ) : (
                      <Bar
                        data={salesDailyChart}
                        options={{
                          scales: {
                            y: { title: { display: true, text: `Revenue (${salesData.currencyCode})` } },
                            ...(salesDailyChart.datasets.length > 1 ? { y1: { position: "right" as const, title: { display: true, text: "Units" }, grid: { drawOnChartArea: false } } } : {}),
                          },
                        }}
                      />
                    )}
                    <div className="chart-type-row" role="group" aria-label="Daily chart type">
                      {(["bar", "line"] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          className={`analytics-preset-chip analytics-preset-chip--sm ${dailyChartType === t ? "active" : ""}`}
                          onClick={() => setDailyChartType(t)}
                          aria-pressed={dailyChartType === t}
                        >
                          {t === "bar" ? "Bar" : "Line"}
                        </button>
                      ))}
                    </div>
                  </article>
                )}

                {(salesMonthlyChart ?? salesMonthlyPieChart) && (
                  <article className="card">
                    <h3>Monthly Revenue</h3>
                    {monthlyChartType === "pie" && salesMonthlyPieChart ? (
                      <>
                        <p className="chart-subtitle">Aggregated across selected period</p>
                        <Doughnut data={salesMonthlyPieChart} options={{ plugins: { legend: { position: "bottom" } } }} />
                      </>
                    ) : monthlyChartType === "line" && salesMonthlyChart ? (
                      <Line
                        data={salesMonthlyChart}
                        options={{ scales: { y: { title: { display: true, text: `Revenue (${salesData.currencyCode})` } } } }}
                      />
                    ) : salesMonthlyChart ? (
                      <Bar
                        data={salesMonthlyChart}
                        options={{
                          scales: {
                            x: { stacked: true },
                            y: { stacked: true, title: { display: true, text: `Revenue (${salesData.currencyCode})` } },
                          },
                        }}
                      />
                    ) : null}
                    <div className="chart-type-row" role="group" aria-label="Monthly chart type">
                      {(["bar", "line", "pie"] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          className={`analytics-preset-chip analytics-preset-chip--sm ${monthlyChartType === t ? "active" : ""}`}
                          onClick={() => setMonthlyChartType(t)}
                          aria-pressed={monthlyChartType === t}
                        >
                          {t === "bar" ? "Bar" : t === "line" ? "Line" : "Pie"}
                        </button>
                      ))}
                    </div>
                  </article>
                )}
              </div>

              {/* Drill-down table */}
              <article className="card analytics-drilldown-card">
                <h3>Category Performance Trends</h3>
                <table className="invoice-table" role="table" aria-label="Sales category breakdown">
                  <thead>
                    <tr>
                      <th scope="col">Category</th>
                      <th scope="col">Total Value</th>
                      <th scope="col">% of Total</th>
                      <th scope="col">Trend</th>
                    </tr>
                  </thead>
                  <tbody>
                    {salesData.categories.map((cat) => {
                      const trendInfo = salesData.trends.find((t) => t.categoryName === cat.categoryName);
                      const isUp = trendInfo?.trend === "up";
                      const isDown = trendInfo?.trend === "down";
                      
                      return (
                        <tr key={cat.categoryName}>
                          <td>{cat.categoryName}</td>
                          <td>{formatCurrency(cat.totalValue, salesData.currencyCode)}</td>
                          <td>{cat.percentage.toFixed(1)}%</td>
                          <td className={`trend-cell trend-cell--${isUp ? "up" : isDown ? "down" : "flat"}`}>
                            {trendInfo ? `${trendInfo.trendPercentage > 0 ? "+" : ""}${trendInfo.trendPercentage}%` : "N/A"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </article>
            </>
          )}
        </>
      )}

      {/* Hiring Analytics */}
      {visibleTab === "hiring" && hiringData && hiringData.totalApplicants === 0 && (
        <DiagnosticsEmptyState plugin="hiring" report={hiringDiagnostics} />
      )}
      {/* (DiagnosticsEmptyState defined below) */}
      {visibleTab === "hiring" && hiringData && hiringData.totalApplicants > 0 && (
        <>
          <div className="metrics-grid">
            <article className="card metric-card">
              <h3>Total Applicants</h3>
              <strong>{hiringData.totalApplicants}</strong>
            </article>
            <article className="card metric-card">
              <h3>Hire Rate</h3>
              <strong>{(hiringData.hireRate * 100).toFixed(1)}%</strong>
            </article>
          </div>

          <div className="chart-grid">
            {hiringFunnelChart && (
              <article className="card">
                <h3>Applicant Funnel</h3>
                <Bar data={hiringFunnelChart} />
              </article>
            )}
            {hiringTrendChart && (
              <article className="card">
                <h3>Monthly Trend</h3>
                <Line data={hiringTrendChart} />
              </article>
            )}
          </div>

          {/* Drill-down table */}
          <article className="card analytics-drilldown-card">
            <h3>Stage Drill-Down</h3>
            <table className="invoice-table" role="table" aria-label="Hiring stage breakdown">
              <thead>
                <tr>
                  <th scope="col">Stage</th>
                  <th scope="col">Count</th>
                  <th scope="col">% of Total</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(hiringData.byStage).map(([stage, count]) => (
                  <tr key={stage}>
                    <td>{stage}</td>
                    <td>{count}</td>
                    <td>{hiringData.totalApplicants > 0 ? ((count / hiringData.totalApplicants) * 100).toFixed(1) : 0}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </article>
        </>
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
