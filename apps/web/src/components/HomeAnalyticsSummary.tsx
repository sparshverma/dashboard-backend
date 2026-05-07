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

/* ── Insight generators ── */

function generateSalesInsights(data: SalesAnalytics | null): string[] {
  if (!data || data.monthly.length === 0) return [];
  const insights: string[] = [];
  const totalRevenue = data.monthly.reduce((s, m) => s + m.totalValue, 0);
  const totalRecords = data.monthly.reduce((s, m) => s + m.recordCount, 0);
  const top = data.categories[0];
  const bottom = data.categories.length > 1 ? data.categories[data.categories.length - 1] : null;

  insights.push(
    `Generated ${formatCurrency(totalRevenue, data.currencyCode)} in revenue from ${totalRecords.toLocaleString()} record${totalRecords === 1 ? "" : "s"} over the last 30 days.`,
  );
  if (top) {
    insights.push(
      `Top channel: ${top.categoryName} drives ${top.percentage.toFixed(1)}% of total revenue — primary growth lever.`,
    );
  }
  if (bottom) {
    insights.push(
      `Weakest channel: ${bottom.categoryName} at ${bottom.percentage.toFixed(1)}% — review and optimise this pipeline for gains.`,
    );
  } else {
    insights.push(
      `${totalRecords.toLocaleString()} record${totalRecords === 1 ? "" : "s"} processed — keep syncing data regularly for richer trend analysis.`,
    );
  }
  return insights.slice(0, 3);
}

function generateHiringInsights(data: HiringAnalytics | null): string[] {
  if (!data || data.totalApplicants === 0) return [];
  const insights: string[] = [];
  const hireRatePct = (data.hireRate * 100).toFixed(1);
  const stages = Object.entries(data.byStage).sort(([, a], [, b]) => b - a);

  insights.push(
    `${data.totalApplicants.toLocaleString()} applicant${data.totalApplicants === 1 ? "" : "s"} entered the pipeline this month with a ${hireRatePct}% hire conversion rate.`,
  );
  if (stages.length > 0) {
    const [topStage, topCount] = stages[0];
    insights.push(
      `Largest stage: ${topStage} holds ${topCount} applicant${topCount === 1 ? "" : "s"} — monitor closely for funnel bottlenecks.`,
    );
  }
  if (data.hireRate < 0.1) {
    insights.push(
      `Hire rate below 10% — consider refining sourcing criteria or tightening screening stages to improve quality.`,
    );
  } else if (data.hireRate >= 0.2) {
    insights.push(
      `Hire rate above 20% — pipeline quality is strong and converting effectively. Focus on volume growth.`,
    );
  } else {
    insights.push(
      `Hire rate between 10–20% — healthy baseline with room to optimise mid-funnel drop-off.`,
    );
  }
  return insights.slice(0, 3);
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
      const [mRes, cRes, schemaRes, hiringRes] = await Promise.all([
        fetchWithAuth(`${API_BASE}/sales/monthly${qStr}`, {}),
        fetchWithAuth(`${API_BASE}/sales/categories${qStr}`, {}),
        fetchWithAuth(`${API_BASE}/sales/schema`, {}),
        fetchWithAuth(`${API_BASE}/hiring/analytics${qStr}`, {}),
      ]);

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

      setSalesData({
        monthly: isDiag(monthlyRaw) ? [] : (monthlyRaw as SalesMonthlyBreakdown[]),
        categories: isDiag(categoriesRaw) ? [] : (categoriesRaw as SalesCategoryDistribution[]),
        currencyCode: String((schema as { currencyCode?: string }).currencyCode || "USD").toUpperCase(),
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

  // ── Derived data ──
  const salesInsights = useMemo(() => generateSalesInsights(salesData), [salesData]);
  const hiringInsights = useMemo(() => generateHiringInsights(hiringData), [hiringData]);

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
      datasets: [{ label: "Applicants by Stage", data: labels.map((l) => hiringData.byStage[l]), backgroundColor: COLORS.slice(0, labels.length) }],
    };
  }, [hiringData]);

  const hiringTrendChart = useMemo(() => {
    if (!hiringData?.byMonth?.length) return null;
    return {
      labels: hiringData.byMonth.map((m) => m.month),
      datasets: [{ label: "Applicants", data: hiringData.byMonth.map((m) => m.count), borderColor: "#03624c", backgroundColor: "rgba(3,98,76,0.18)" }],
    };
  }, [hiringData]);

  const totalRevenue = salesData?.monthly?.reduce((s, m) => s + m.totalValue, 0) ?? 0;
  const currencyCode = salesData?.currencyCode ?? "USD";

  if (loading) {
    return (
      <div className="home-analytics-summary" aria-busy="true" aria-label="Loading dashboard analytics">
        {/* AI insights skeleton */}
        <div className="loading-skeleton">
          <div className="skeleton-row">
            <div className="skeleton-block skeleton-block--insights" />
          </div>
        </div>
        {/* Analytics columns skeleton */}
        <div className="analytics-columns">
          <div className="loading-skeleton">
            <div className="skeleton-row">
              <div className="skeleton-block skeleton-block--short" />
              <div className="skeleton-block skeleton-block--short" />
            </div>
            <div className="skeleton-row">
              <div className="skeleton-block skeleton-block--tall" />
            </div>
          </div>
          <div className="loading-skeleton">
            <div className="skeleton-row">
              <div className="skeleton-block skeleton-block--short" />
              <div className="skeleton-block skeleton-block--short" />
            </div>
            <div className="skeleton-row">
              <div className="skeleton-block skeleton-block--tall" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="home-analytics-summary">

      {/* ── AI Insights ── */}
      <section className="ai-insights-card card" aria-label="AI-powered insights for the last month">
        <header className="ai-insights-header">
          <span className="ai-insights-icon" aria-hidden="true">✦</span>
          <h2 className="ai-insights-title">AI Insights</h2>
          <span className="ai-insights-badge">Last 1 Month</span>
        </header>

        <div className="ai-insights-columns">
          {/* Sales insights */}
          <div className="ai-insights-group">
            <h3 className="ai-insights-group-title">Sales</h3>
            {salesInsights.length > 0 ? (
              <ul className="ai-insight-list" role="list">
                {salesInsights.map((text, i) => (
                  <li key={i} className="ai-insight-item">{text}</li>
                ))}
              </ul>
            ) : (
              <p className="ai-insight-empty">
                {salesWarning ? "Insights unavailable — sales data could not be loaded." : "No sales data yet for this period. Add records to unlock insights."}
              </p>
            )}
          </div>

          {/* Hiring insights */}
          <div className="ai-insights-group">
            <h3 className="ai-insights-group-title">Hiring</h3>
            {hiringInsights.length > 0 ? (
              <ul className="ai-insight-list" role="list">
                {hiringInsights.map((text, i) => (
                  <li key={i} className="ai-insight-item">{text}</li>
                ))}
              </ul>
            ) : (
              <p className="ai-insight-empty">
                {hiringWarning ? "Insights unavailable — hiring data could not be loaded." : "No hiring data yet for this period. Sync applicants to unlock insights."}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* ── Analytics Columns ── */}
      <div className="analytics-columns">

        {/* Sales Analytics */}
        <section className="home-analytics-section" aria-label="Sales analytics — last month">
          <h2 className="home-analytics-heading">
            Sales Analytics
            <span className="home-analytics-period">Last 1 Month</span>
          </h2>

          {salesWarning && (
            <div className="card analytics-warn-card" role="status" aria-live="polite">
              <strong>Heads up:</strong> {salesWarning}
              <button type="button" className="btn-secondary analytics-warn-retry" onClick={load}>Retry</button>
            </div>
          )}

          {salesData && salesData.monthly.length === 0 && !salesWarning ? (
            <div className="card empty-state-card">
              <p>No sales data for the last month. Ingest leads or widen the range in Sales Analytics.</p>
            </div>
          ) : salesData && salesData.monthly.length > 0 && (
            <>
              <div className="metrics-grid metrics-grid--compact">
                <article className="card metric-card">
                  <h3>Total Revenue</h3>
                  <strong>{formatCurrency(totalRevenue, currencyCode)}</strong>
                </article>
                <article className="card metric-card">
                  <h3>Top Channel</h3>
                  <strong>{salesData.categories[0]?.categoryName ?? "N/A"}</strong>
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
                      responsive: true,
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
                    options={{ responsive: true, plugins: { legend: { position: "bottom" } } }}
                  />
                </article>
              )}
            </>
          )}
        </section>

        {/* Hiring Analytics */}
        <section className="home-analytics-section" aria-label="Hiring analytics — last month">
          <h2 className="home-analytics-heading">
            Hiring Analytics
            <span className="home-analytics-period">Last 1 Month</span>
          </h2>

          {hiringWarning && (
            <div className="card analytics-warn-card" role="status" aria-live="polite">
              <strong>Heads up:</strong> {hiringWarning}
              <button type="button" className="btn-secondary analytics-warn-retry" onClick={load}>Retry</button>
            </div>
          )}

          {hiringData && hiringData.totalApplicants === 0 && !hiringWarning ? (
            <div className="card empty-state-card">
              <p>No hiring data for the last month. Sync applicant data or check Hiring Analytics for a wider range.</p>
            </div>
          ) : hiringData && hiringData.totalApplicants > 0 && (
            <>
              <div className="metrics-grid metrics-grid--compact">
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
                    options={{ responsive: true, plugins: { legend: { position: "bottom" } } }}
                  />
                </article>
              )}

              {hiringTrendChart && (
                <article className="card">
                  <h3>Monthly Applicant Trend</h3>
                  <Line
                    data={hiringTrendChart}
                    options={{ responsive: true, plugins: { legend: { position: "bottom" } } }}
                  />
                </article>
              )}
            </>
          )}
        </section>

      </div>
    </div>
  );
}
