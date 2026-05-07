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

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, ArcElement, Tooltip, Legend);

/* ── Types ── */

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

type SalesAnalytics = {
  monthly: SalesMonthlyBreakdown[];
  categories: SalesCategoryDistribution[];
  currencyCode: string;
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

const COLORS = ["#03624c", "#87d9c7", "#b64d1a", "#f1b876", "#2f4858", "#8a9a5b", "#e07c24", "#4a90d9"];

const EMPTY_HIRING: HiringAnalytics = {
  totalApplicants: 0,
  hireRate: 0,
  byStage: {},
  bySource: {},
  byMonth: [],
};

function isAnalyticsDiagnostic(value: unknown): value is AnalyticsDiagnostic {
  return typeof value === "object" && value !== null;
}

function isFatalDiagnostic(payload: AnalyticsDiagnostic): boolean {
  return payload.ok === false || Boolean(payload.errorCode);
}

function pad(value: number) {
  return value.toString().padStart(2, "0");
}

function formatDateTimeLocal(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getOneMonthRange() {
  const end = new Date();
  const start = new Date(end);
  start.setMonth(start.getMonth() - 1);
  return {
    from: formatDateTimeLocal(start),
    to: formatDateTimeLocal(end),
  };
}

function toIsoOrEmpty(value: string) {
  return value ? new Date(value).toISOString() : "";
}

/* ── Component ── */

export function HomeAnalyticsSummary() {
  const [salesData, setSalesData] = useState<SalesAnalytics | null>(null);
  const [hiringData, setHiringData] = useState<HiringAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [salesWarning, setSalesWarning] = useState<string | null>(null);
  const [hiringWarning, setHiringWarning] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setSalesWarning(null);
    setHiringWarning(null);

    const range = getOneMonthRange();
    const params = new URLSearchParams();
    if (range.from) params.set("dateFrom", toIsoOrEmpty(range.from));
    if (range.to) params.set("dateTo", toIsoOrEmpty(range.to));
    const qStr = params.toString() ? `?${params.toString()}` : "";

    try {
      // Fetch sales + hiring in parallel
      const [mRes, cRes, schemaRes, hiringRes] = await Promise.all([
        fetchWithAuth(`${API_BASE}/sales/monthly${qStr}`, {}),
        fetchWithAuth(`${API_BASE}/sales/categories${qStr}`, {}),
        fetchWithAuth(`${API_BASE}/sales/schema`, {}),
        fetchWithAuth(`${API_BASE}/hiring/analytics${qStr}`, {}),
      ]);

      // Auth redirect
      if ([mRes, cRes, schemaRes, hiringRes].some((r) => r.status === 401 || r.status === 403)) {
        clearSessionCache();
        window.location.replace("/");
        return;
      }

      // ── Sales ──
      const monthlyRaw = mRes.ok ? await mRes.json().catch(() => []) : [];
      const categoriesRaw = cRes.ok ? await cRes.json().catch(() => []) : [];
      const schema = schemaRes.ok ? await schemaRes.json().catch(() => ({ currencyCode: "USD" })) : { currencyCode: "USD" };

      const isDiag = (v: unknown) => isAnalyticsDiagnostic(v) && (v.ok === false || v.partial === true);
      if (!mRes.ok && !cRes.ok) {
        setSalesWarning("Sales analytics are temporarily unavailable.");
      } else if (isDiag(monthlyRaw) || isDiag(categoriesRaw)) {
        const firstDiag = [monthlyRaw, categoriesRaw].find(isDiag) as AnalyticsDiagnostic;
        setSalesWarning(firstDiag.message || "Sales data is temporarily degraded.");
      }

      const monthly = isDiag(monthlyRaw) ? [] : monthlyRaw;
      const categories = isDiag(categoriesRaw) ? [] : categoriesRaw;
      setSalesData({
        monthly,
        categories,
        currencyCode: String(schema.currencyCode || "USD").toUpperCase(),
      });

      // ── Hiring ──
      const hiringRaw: unknown = hiringRes.ok
        ? await hiringRes.json().catch(() => null)
        : { ok: false, partial: true, errorCode: "DATA_UNAVAILABLE", message: `Hiring analytics unavailable (HTTP ${hiringRes.status})` };

      const hiringPayload: unknown =
        hiringRaw !== null && typeof hiringRaw === "object" && "ok" in hiringRaw && (hiringRaw as { ok: unknown }).ok === true && "data" in hiringRaw
          ? (hiringRaw as { data: unknown }).data
          : hiringRaw;

      if (isAnalyticsDiagnostic(hiringPayload) && isFatalDiagnostic(hiringPayload)) {
        setHiringWarning(hiringPayload.message || "Hiring analytics are temporarily unavailable.");
        setHiringData(EMPTY_HIRING);
      } else if (isAnalyticsDiagnostic(hiringPayload) && hiringPayload.partial === true) {
        if (hiringPayload.message) setHiringWarning(`Hiring: ${hiringPayload.message}`);
        setHiringData({ ...EMPTY_HIRING, ...(hiringPayload as Partial<HiringAnalytics>) });
      } else {
        setHiringData(hiringPayload as HiringAnalytics);
      }
    } catch {
      setSalesWarning("Failed to load analytics data.");
      setHiringWarning("Failed to load analytics data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // ── Chart data ──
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
        stack: "Stack 0",
      })),
    };
  }, [salesData]);

  const hiringFunnelChart = useMemo(() => {
    if (!hiringData?.byStage || Object.keys(hiringData.byStage).length === 0) return null;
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
      <div className="loading-skeleton" aria-busy="true" aria-label="Loading analytics summary">
        <div className="skeleton-row">
          <div className="skeleton-block skeleton-block--tall" />
          <div className="skeleton-block skeleton-block--tall" />
        </div>
      </div>
    );
  }

  const totalRevenue = salesData?.monthly?.reduce((sum, m) => sum + m.totalValue, 0) ?? 0;
  const topCategory = salesData?.categories?.[0]?.categoryName ?? "N/A";
  const currencyCode = salesData?.currencyCode ?? "USD";

  return (
    <div className="home-analytics-summary">
      {/* ── Sales Analytics (1 Month) ── */}
      <section className="home-analytics-section" aria-label="Sales analytics — last month">
        <h2 className="home-analytics-heading">Sales Analytics <span className="home-analytics-period">Last 1 Month</span></h2>

        {salesWarning && (
          <div className="card analytics-warning-card" role="status" aria-live="polite">
            <strong>Heads up:</strong> {salesWarning}
            <button type="button" className="btn-secondary analytics-warning-retry" onClick={load}>Retry</button>
          </div>
        )}

        {salesData && salesData.monthly.length === 0 && !salesWarning ? (
          <div className="card empty-state-card">
            <p>No sales data found for the last month. Ingest leads or widen the time range in Sales Analytics.</p>
          </div>
        ) : salesData && salesData.monthly.length > 0 && (
          <>
            <div className="metrics-grid">
              <article className="card metric-card">
                <h3>Total Revenue</h3>
                <strong>{formatCurrency(totalRevenue, currencyCode)}</strong>
              </article>
              <article className="card metric-card">
                <h3>Top Channel</h3>
                <strong>{topCategory}</strong>
              </article>
              <article className="card metric-card">
                <h3>Records</h3>
                <strong>{salesData.monthly.reduce((s, m) => s + m.recordCount, 0).toLocaleString()}</strong>
              </article>
            </div>

            {salesMonthlyChart && (
              <article className="card">
                <h3>Monthly Revenue</h3>
                <Bar
                  data={salesMonthlyChart}
                  options={{
                    scales: {
                      x: { stacked: true },
                      y: { stacked: true, title: { display: true, text: `Revenue (${currencyCode})` } },
                    },
                    plugins: { legend: { position: "bottom" } },
                  }}
                />
              </article>
            )}

            {salesData.categories.length > 0 && (
              <article className="card">
                <h3>Category Breakdown</h3>
                <Doughnut
                  data={{
                    labels: salesData.categories.map((c) => c.categoryName),
                    datasets: [{
                      data: salesData.categories.map((c) => c.totalValue),
                      backgroundColor: COLORS.slice(0, salesData.categories.length),
                      borderWidth: 2,
                      borderColor: "#fff",
                    }],
                  }}
                  options={{ plugins: { legend: { position: "bottom" } } }}
                />
              </article>
            )}
          </>
        )}
      </section>

      {/* ── Hiring Analytics (1 Month) ── */}
      <section className="home-analytics-section" aria-label="Hiring analytics — last month">
        <h2 className="home-analytics-heading">Hiring Analytics <span className="home-analytics-period">Last 1 Month</span></h2>

        {hiringWarning && (
          <div className="card analytics-warning-card" role="status" aria-live="polite">
            <strong>Heads up:</strong> {hiringWarning}
            <button type="button" className="btn-secondary analytics-warning-retry" onClick={load}>Retry</button>
          </div>
        )}

        {hiringData && hiringData.totalApplicants === 0 && !hiringWarning ? (
          <div className="card empty-state-card">
            <p>No hiring data found for the last month. Sync applicant data or check Hiring Analytics for a wider range.</p>
          </div>
        ) : hiringData && hiringData.totalApplicants > 0 && (
          <>
            <div className="metrics-grid">
              <article className="card metric-card">
                <h3>Total Applicants</h3>
                <strong>{hiringData.totalApplicants.toLocaleString()}</strong>
              </article>
              <article className="card metric-card">
                <h3>Hire Rate</h3>
                <strong>{(hiringData.hireRate * 100).toFixed(1)}%</strong>
              </article>
            </div>

            {hiringFunnelChart && (
              <article className="card">
                <h3>Applicant Funnel</h3>
                <Bar
                  data={hiringFunnelChart}
                  options={{ plugins: { legend: { position: "bottom" } } }}
                />
              </article>
            )}

            {hiringTrendChart && (
              <article className="card">
                <h3>Monthly Applicant Trend</h3>
                <Line
                  data={hiringTrendChart}
                  options={{ plugins: { legend: { position: "bottom" } } }}
                />
              </article>
            )}
          </>
        )}
      </section>
    </div>
  );
}
