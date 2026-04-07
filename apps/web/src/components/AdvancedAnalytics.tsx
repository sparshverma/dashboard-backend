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
import { fetchWithAuth } from "../lib/auth";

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

type AdvancedAnalyticsProps = {
  mode?: "sales" | "hiring" | "both";
};

export function AdvancedAnalytics({ mode = "both" }: AdvancedAnalyticsProps) {
  const [salesData, setSalesData] = useState<SalesAnalytics | null>(null);
  const [hiringData, setHiringData] = useState<HiringAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [stageFilter, setStageFilter] = useState("");
  const [activeTab, setActiveTab] = useState<"sales" | "hiring">(mode === "hiring" ? "hiring" : "sales");
  const visibleTab = mode === "both" ? activeTab : mode;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      if (statusFilter) params.set("status", statusFilter);

      const hiringParams = new URLSearchParams();
      if (dateFrom) hiringParams.set("dateFrom", dateFrom);
      if (dateTo) hiringParams.set("dateTo", dateTo);
      if (stageFilter) hiringParams.set("stage", stageFilter);

      const [salesRes, hiringRes] = await Promise.all([
        fetchWithAuth(`${API_BASE}/sales/analytics?${params}`, {}, TENANT),
        fetchWithAuth(`${API_BASE}/hiring/analytics?${hiringParams}`, {}, TENANT),
      ]);

      if (salesRes.ok) setSalesData((await salesRes.json()) as SalesAnalytics);
      if (hiringRes.ok) setHiringData((await hiringRes.json()) as HiringAnalytics);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, stageFilter, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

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
        <button onClick={() => void load()}>Retry</button>
      </section>
    );
  }

  return (
    <section aria-label="Advanced analytics">
      <h2>Advanced Analytics</h2>

      {/* Filter Bar */}
      <div className="filter-bar card" role="search" aria-label="Analytics filters">
        <label>
          From
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} aria-label="Date from" />
        </label>
        <label>
          To
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} aria-label="Date to" />
        </label>
        {activeTab === "sales" && (
          <label>
            Status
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
        {activeTab === "hiring" && (
          <label>
            Stage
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
        <button onClick={() => void load()}>Apply Filters</button>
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
