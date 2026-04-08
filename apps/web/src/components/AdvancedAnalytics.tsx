"use client";

import React, { useEffect, useMemo, useState } from "react";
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
import { clearTokens, fetchWithAuth } from "../lib/auth";

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, ArcElement, Tooltip, Legend);

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
const TENANT = process.env.NEXT_PUBLIC_DEFAULT_TENANT || "demo-tenant";

type SalesAnalytics = {
  totalLeads: number;
  pipelineValue: number;
  wonValue: number;
  conversionRate: number;
  byStatus: Record<string, { count: number; value: number }>;
  bySource: Record<string, { count: number; value: number }>;
  byMonth: Array<{ month: string; count: number; value: number }>;
};

type HiringAnalytics = {
  totalApplicants: number;
  hireRate: number;
  byStage: Record<string, number>;
  bySource: Record<string, number>;
  byMonth: Array<{ month: string; count: number }>;
};

const COLORS = ["#03624c", "#87d9c7", "#b64d1a", "#f1b876", "#2f4858", "#8a9a5b", "#e07c24", "#4a90d9"];

type AnalyticsPreset = "24h" | "7d" | "3w" | "1m" | "1y" | "custom";
type AnalyticsTarget = "sales" | "hiring";
type AnalyticsFilters = {
  preset: AnalyticsPreset;
  statusFilter: string;
  stageFilter: string;
  sourceFilter: string;
  customFrom: string;
  customTo: string;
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
    if (filters.statusFilter) params.set("status", filters.statusFilter);
    if (filters.sourceFilter) params.set("segment", filters.sourceFilter);
    const query = params.toString();
    return `${API_BASE}/sales/analytics${query ? `?${query}` : ""}`;
  }

  if (filters.stageFilter) params.set("stage", filters.stageFilter);
  if (filters.sourceFilter) params.set("source", filters.sourceFilter);
  const query = params.toString();
  return `${API_BASE}/hiring/analytics${query ? `?${query}` : ""}`;
}

type AdvancedAnalyticsProps = {
  mode?: "sales" | "hiring" | "both";
};

export function AdvancedAnalytics({ mode = "both" }: AdvancedAnalyticsProps) {
  const [salesData, setSalesData] = useState<SalesAnalytics | null>(null);
  const [hiringData, setHiringData] = useState<HiringAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [timePreset, setTimePreset] = useState<AnalyticsPreset>("7d");
  const [statusFilter, setStatusFilter] = useState("");
  const [stageFilter, setStageFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const defaultCustomRange = getDefaultCustomRange();
  const [customFrom, setCustomFrom] = useState(() => defaultCustomRange.from);
  const [customTo, setCustomTo] = useState(() => defaultCustomRange.to);
  const [activeTab, setActiveTab] = useState<"sales" | "hiring">(mode === "hiring" ? "hiring" : "sales");
  const visibleTab = mode === "both" ? activeTab : mode;

  function buildFilters(nextPreset: AnalyticsPreset = timePreset): AnalyticsFilters {
    return {
      preset: nextPreset,
      statusFilter,
      stageFilter,
      sourceFilter,
      customFrom,
      customTo,
    };
  }

  async function load(filters: AnalyticsFilters) {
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

    setLoading(true);
    setError(null);

    try {
      const targets: AnalyticsTarget[] = mode === "both" ? ["sales", "hiring"] : [mode as AnalyticsTarget];
      const responses = await Promise.all(
        targets.map(async (target) => {
          const response = await fetchWithAuth(buildRequestUrl(target, filters), {}, TENANT);
          return { target, response };
        }),
      );

      if (responses.some(({ response }) => response.status === 401 || response.status === 403)) {
        clearTokens();
        window.location.replace("/");
        return;
      }

      const failedResponse = responses.find(({ response }) => !response.ok);
      if (failedResponse) {
        throw new Error(`Failed to load ${failedResponse.target} analytics.`);
      }

      const payloads = await Promise.all(
        responses.map(async ({ target, response }) => ({ target, data: (await response.json()) as SalesAnalytics | HiringAnalytics })),
      );

      for (const payload of payloads) {
        if (payload.target === "sales") {
          setSalesData(payload.data as SalesAnalytics);
        } else {
          setHiringData(payload.data as HiringAnalytics);
        }
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(buildFilters());
  }, []);

  const handlePresetSelect = (preset: AnalyticsPreset) => {
    if (preset === "custom") {
      const seededRange = timePreset === "custom" ? { from: customFrom, to: customTo } : getPresetRange(timePreset as Exclude<AnalyticsPreset, "custom">);
      setCustomFrom(seededRange.from);
      setCustomTo(seededRange.to);
      setTimePreset("custom");
      return;
    }

    setTimePreset(preset);
    void load(buildFilters(preset));
  };

  const handleApplyFilters = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void load(buildFilters());
  };

  const salesStatusChart = useMemo(() => {
    if (!salesData?.byStatus) return null;
    const labels = Object.keys(salesData.byStatus);
    return {
      labels,
      datasets: [{
        label: "Leads by Status",
        data: labels.map((l) => salesData.byStatus[l].count),
        backgroundColor: COLORS.slice(0, labels.length),
      }],
    };
  }, [salesData]);

  const salesSourceChart = useMemo(() => {
    if (!salesData?.bySource) return null;
    const labels = Object.keys(salesData.bySource);
    return {
      labels,
      datasets: [{
        label: "Leads by Source",
        data: labels.map((l) => salesData.bySource[l].count),
        backgroundColor: COLORS.slice(0, labels.length),
      }],
    };
  }, [salesData]);

  const salesTrendChart = useMemo(() => {
    if (!salesData?.byMonth?.length) return null;
    return {
      labels: salesData.byMonth.map((m) => m.month),
      datasets: [
        {
          label: "Lead Count",
          data: salesData.byMonth.map((m) => m.count),
          borderColor: "#03624c",
          backgroundColor: "rgba(3, 98, 76, 0.2)",
          yAxisID: "y",
        },
        {
          label: "Pipeline Value ($)",
          data: salesData.byMonth.map((m) => m.value),
          borderColor: "#b64d1a",
          backgroundColor: "rgba(182, 77, 26, 0.2)",
          yAxisID: "y1",
        },
      ],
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
        <div className="loading-skeleton">
          <div className="skeleton-block analytics-loading-block" />
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="card error-card" role="alert">
        <h3>Analytics Error</h3>
        <p>{error}</p>
        <button onClick={() => void load(buildFilters())}>Retry</button>
      </section>
    );
  }

  return (
    <section aria-label="Advanced analytics">
      <h2>Advanced Analytics</h2>

      <form className="card analytics-filter-panel" role="search" aria-label="Analytics filters" onSubmit={handleApplyFilters}>
        <div className="analytics-filter-panel-header">
          <div>
            <p className="dashboard-widget-kicker">Time filters</p>
            <h3>Choose a window, then refine it</h3>
            <p className="analytics-filter-copy">
              Presets apply immediately. Custom mode opens exact date and time inputs for a precise range.
            </p>
          </div>
          <button type="submit" className="analytics-submit-button">
            {timePreset === "custom" ? "Apply custom range" : "Apply filters"}
          </button>
        </div>

        <div className="analytics-preset-row" role="group" aria-label="Time period presets">
          {PRESET_OPTIONS.map((preset) => (
            <button
              key={preset.value}
              type="button"
              className={`analytics-preset-chip ${timePreset === preset.value ? "active" : ""}`}
              onClick={() => handlePresetSelect(preset.value)}
            >
              <strong>{preset.label}</strong>
              <span>{preset.description}</span>
            </button>
          ))}
        </div>

        <div className="analytics-control-grid">
          {visibleTab === "sales" && (
            <label className="analytics-field">
              <span>Status</span>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Status filter">
                <option value="">All</option>
                <option value="new">New</option>
                <option value="contacted">Contacted</option>
                <option value="qualified">Qualified</option>
                <option value="won">Won</option>
                <option value="lost">Lost</option>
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

          <label className="analytics-field">
            <span>Source</span>
            <input
              type="text"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              placeholder={visibleTab === "sales" ? "Lead source or segment" : "Applicant source"}
              aria-label="Source filter"
            />
          </label>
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
            <p className="analytics-range-hint">Custom ranges use your local time and include the end timestamp.</p>
          </div>
        )}
      </form>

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
          <div className="metrics-grid">
            <article className="card metric-card">
              <h3>Total Leads</h3>
              <strong>{salesData.totalLeads}</strong>
            </article>
            <article className="card metric-card">
              <h3>Pipeline Value</h3>
              <strong>${salesData.pipelineValue.toLocaleString()}</strong>
            </article>
            <article className="card metric-card">
              <h3>Won Value</h3>
              <strong>${salesData.wonValue.toLocaleString()}</strong>
            </article>
            <article className="card metric-card">
              <h3>Conversion Rate</h3>
              <strong>{(salesData.conversionRate * 100).toFixed(1)}%</strong>
            </article>
          </div>

          <div className="chart-grid">
            {salesStatusChart && (
              <article className="card">
                <h3>Leads by Status</h3>
                <Doughnut data={salesStatusChart} />
              </article>
            )}
            {salesSourceChart && (
              <article className="card">
                <h3>Leads by Source (Segment)</h3>
                <Bar data={salesSourceChart} />
              </article>
            )}
            {salesTrendChart && (
              <article className="card">
                <h3>Monthly Trend</h3>
                <Line
                  data={salesTrendChart}
                  options={{
                    scales: {
                      y: { position: "left", title: { display: true, text: "Count" } },
                      y1: { position: "right", title: { display: true, text: "Value ($)" }, grid: { drawOnChartArea: false } },
                    },
                  }}
                />
              </article>
            )}
          </div>

          {/* Drill-down table */}
          <article className="card analytics-drilldown-card">
            <h3>Status Drill-Down</h3>
            <table className="invoice-table" role="table" aria-label="Sales status breakdown">
              <thead>
                <tr>
                  <th scope="col">Status</th>
                  <th scope="col">Count</th>
                  <th scope="col">Total Value</th>
                  <th scope="col">% of Pipeline</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(salesData.byStatus).map(([status, data]) => (
                  <tr key={status}>
                    <td>{status}</td>
                    <td>{data.count}</td>
                    <td>${data.value.toLocaleString()}</td>
                    <td>{salesData.pipelineValue > 0 ? ((data.value / salesData.pipelineValue) * 100).toFixed(1) : 0}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </article>
        </>
      )}

      {/* Hiring Analytics */}
      {visibleTab === "hiring" && hiringData && (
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
