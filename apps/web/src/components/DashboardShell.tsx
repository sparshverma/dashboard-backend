"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Chart,
  CategoryScale,
  LinearScale,
  BarElement,
  ArcElement,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
} from "chart.js";
import { Bar, Doughnut, Line } from "react-chartjs-2";
import { fetchWithAuth } from "../lib/auth";
import { TaskList } from "./TaskList";
import { AdvancedAnalytics } from "./AdvancedAnalytics";
import { PluginSetup } from "./PluginSetup";
import { OrganizationManager } from "./OrganizationManager";

Chart.register(CategoryScale, LinearScale, BarElement, ArcElement, PointElement, LineElement, Tooltip, Legend);

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:4000";
const TENANT = process.env.NEXT_PUBLIC_DEFAULT_TENANT || "demo-tenant";
const BILLING_ROUTE = "/billing" as const;

const tabs = [
  { key: "overview", label: "Overview" },
  { key: "analytics", label: "Analytics" },
  { key: "plugins", label: "Plugins" },
  { key: "organization", label: "Organization" },
];

const crmLinks = [
  { href: "/crm/deals" as const, label: "Deals" },
  { href: "/crm/contacts" as const, label: "Contacts" },
  { href: "/crm/companies" as const, label: "Companies" },
];

function TrendIndicator({ value, label }: { value: number; label: string }) {
  const isPositive = value >= 0;
  return (
    <div className={`trend-indicator ${isPositive ? "positive" : "negative"}`}>
      <span>{isPositive ? "↑" : "↓"}</span>
      <span>{Math.abs(value)}%</span>
      <span className="trend-label">{label}</span>
    </div>
  );
}

function ConfidenceBar({ score }: { score: number }) {
  const percentage = Math.min(Math.max(score * 100, 0), 100);
  let color = "var(--accent)";
  if (percentage < 40) color = "var(--warn)";
  else if (percentage < 70) color = "var(--accent-purple)";

  return (
    <div className="confidence-container">
      <div className="confidence-label">
        <span>Confidence</span>
        <span>{percentage.toFixed(0)}%</span>
      </div>
      <div className="confidence-track">
        <div 
          className="confidence-fill" 
          style={{ width: `${percentage}%`, backgroundColor: color }} 
        />
      </div>
    </div>
  );
}

export function DashboardShell() {
  /* ── Theme ── */
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    const saved = localStorage.getItem("zitboard-theme") as "light" | "dark" | null;
    if (saved) {
      setTheme(saved);
      document.documentElement.setAttribute("data-theme", saved);
    } else {
      const isDark =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches;
      const initial = isDark ? "dark" : "light";
      setTheme(initial);
      document.documentElement.setAttribute("data-theme", initial);
    }
  }, []);

  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    localStorage.setItem("zitboard-theme", next);
    document.documentElement.setAttribute("data-theme", next);
  };

  /* ── Data ── */
  const [salesTrend, setSalesTrend] = useState<any>(null);
  const [hiringFunnel, setHiringFunnel] = useState<any>(null);
  const [recommendations, setRecommendations] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("overview");

  useEffect(() => {
    async function load() {
      try {
        const [salesRes, hiringRes, recsRes] = await Promise.all([
          fetchWithAuth(`${API_BASE}/api/analytics/sales-trend`, {}, TENANT),
          fetchWithAuth(`${API_BASE}/api/analytics/hiring-funnel`, {}, TENANT),
          fetchWithAuth(`${API_BASE}/api/analytics/recommendations`, {}, TENANT),
        ]);

        if (!salesRes.ok || !hiringRes.ok || !recsRes.ok) {
          setError("One or more dashboard requests failed. Please check connectivity.");
          setLoading(false);
          return;
        }

        const [salesData, hiringData, recsData] = await Promise.all([
          salesRes.json(),
          hiringRes.json(),
          recsRes.json(),
        ]);

        setSalesTrend(salesData);
        setHiringFunnel(hiringData);
        setRecommendations(recsData);
      } catch (err) {
        setError("Failed to load dashboard data. Is the API running?");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  /* ── Chart data ── */
  const salesData = {
    labels: ["Pipeline", "Won"],
    datasets: [
      {
        label: "Value ($)",
        data: [salesTrend?.pipelineValue ?? 0, salesTrend?.wonValue ?? 0],
        backgroundColor: ["#14b8a6", "#8b5cf6"],
      },
    ],
  };

  const funnelData = {
    labels: Object.keys(hiringFunnel?.stageCounts ?? {}),
    datasets: [
      {
        data: Object.values(hiringFunnel?.stageCounts ?? {}),
        backgroundColor: ["#14b8a6", "#2dd4bf", "#8b5cf6", "#a855f7", "#0f172a", "#1e293b"],
      },
    ],
  };

  /* ── Render ── */
  return (
    <div className="dashboard-root">
      {/* ── Sidebar ── */}
      <aside className="dashboard-sidebar">
        <a href="https://www.zitboard.dev" className="sidebar-logo" aria-label="Go to ZitBoard home">
          <img src="/logo_nobg.webp" alt="ZitBoard Logo" />
          <span>ZitBoard</span>
        </a>

        <nav className="sidebar-nav" aria-label="Dashboard sections">
          <div className="sidebar-nav-primary">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                className={`sidebar-link ${activeTab === tab.key ? "active" : ""}`}
                onClick={() => setActiveTab(tab.key)}
                aria-current={activeTab === tab.key ? "page" : undefined}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="sidebar-section-divider sidebar-module-card">
            <span className="sidebar-section-label">CRM Modules</span>
            {crmLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="sidebar-link sidebar-link-secondary"
              >
                {link.label}
              </Link>
            ))}
          </div>
        </nav>

        <div className="sidebar-footer-card">
          <p className="sidebar-footer-title">Workspace Theme</p>
          <button className="theme-toggle" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === "light" ? "🌙 Dark Mode" : "☀️ Light Mode"}
          </button>
          <p className="sidebar-footer-note">Floating command navigation</p>
        </div>
      </aside>

      {/* ── Main ── */}
      <main className="dashboard-main" role="main">
        <header className="dashboard-header">
          <h1>{tabs.find((t) => t.key === activeTab)?.label}</h1>
          <div className="header-actions">
            <Link href={BILLING_ROUTE}>
              <button className="user-profile-btn">Billing</button>
            </Link>
            <button className="user-profile-btn">Profile</button>
          </div>
        </header>

        <div id="main-content">
          {activeTab === "overview" && (
            <div role="tabpanel" id="panel-overview" aria-labelledby="tab-overview">
              {loading ? (
                <div className="loading-skeleton" aria-busy="true" aria-label="Loading dashboard data">
                  <div className="skeleton-row">
                    <div className="skeleton-block" style={{ height: "80px" }} />
                    <div className="skeleton-block" style={{ height: "80px" }} />
                    <div className="skeleton-block" style={{ height: "80px" }} />
                  </div>
                  <div className="skeleton-row">
                    <div className="skeleton-block" style={{ height: "200px" }} />
                    <div className="skeleton-block" style={{ height: "200px" }} />
                  </div>
                </div>
              ) : error ? (
                <section className="card error-card" role="alert">
                  <h2>Dashboard Error</h2>
                  <p>{error}</p>
                  <button onClick={() => window.location.reload()}>Retry</button>
                </section>
              ) : (
                <>
                  <section className="metrics-grid" aria-label="Key metrics">
                    <article className="card metric-card">
                      <div className="metric-header">
                        <h3>Total Leads</h3>
                        <TrendIndicator value={12} label="vs last month" />
                      </div>
                      <strong style={{ color: "var(--accent)" }}>
                        {salesTrend?.totalLeads ?? 0}
                      </strong>
                    </article>
                    <article className="card metric-card">
                      <div className="metric-header">
                        <h3>Total Applicants</h3>
                        <TrendIndicator value={-5} label="vs last month" />
                      </div>
                      <strong style={{ color: "var(--accent-purple)" }}>
                        {hiringFunnel?.totalApplicants ?? 0}
                      </strong>
                    </article>
                    <article className="card metric-card">
                      <div className="metric-header">
                        <h3>Top Lead Signals</h3>
                      </div>
                      <strong>{recommendations?.topLeads?.length ?? 0}</strong>
                    </article>
                  </section>

                  <section className="chart-grid" aria-label="Charts" style={{ marginTop: "1.25rem" }}>
                    <article className="card">
                      <h3 style={{ margin: "0 0 1rem", fontSize: "1rem" }}>Sales Value Trend</h3>
                      {salesTrend?.pipelineValue === 0 && salesTrend?.wonValue === 0 ? (
                        <p className="empty-state">No sales data available yet. Ingest leads to see trends.</p>
                      ) : (
                        <Bar
                          data={salesData}
                          options={{ plugins: { legend: { position: "bottom" as const } } }}
                        />
                      )}
                    </article>
                    <article className="card">
                      <h3 style={{ margin: "0 0 1rem", fontSize: "1rem" }}>Hiring Funnel</h3>
                      {Object.keys(hiringFunnel?.stageCounts ?? {}).length === 0 ? (
                        <p className="empty-state">No applicant data yet. Sync hiring data to see the funnel.</p>
                      ) : (
                        <Doughnut
                          data={funnelData}
                          options={{ plugins: { legend: { position: "bottom" as const } } }}
                        />
                      )}
                    </article>
                    <article className="card">
                      <h3 style={{ margin: "0 0 1rem", fontSize: "1rem" }}>Performance Snapshot</h3>
                      <Line
                        data={{
                          labels: ["W1", "W2", "W3", "W4"],
                          datasets: [
                            {
                              label: "Lead Quality",
                              data: [48, 58, 72, 79],
                              borderColor: "#14b8a6",
                              backgroundColor: "rgba(20, 184, 166, 0.15)",
                            },
                            {
                              label: "Applicant Fit",
                              data: [42, 51, 60, 74],
                              borderColor: "#8b5cf6",
                              backgroundColor: "rgba(139, 92, 246, 0.2)",
                            },
                          ],
                        }}
                      />
                    </article>
                  </section>

                  <section className="insight-grid" aria-label="AI recommendations and tasks" style={{ marginTop: "1.25rem" }}>
                    <article className="card">
                      <h3 style={{ margin: "0 0 0.5rem", fontSize: "1rem" }}>AI: Top Leads</h3>
                      {recommendations?.models?.leads && (
                        <p className="ai-model-tag">
                          Model: {recommendations.models.leads}
                        </p>
                      )}
                      {(recommendations?.topLeads ?? []).length === 0 ? (
                        <p className="empty-state">No AI recommendations available.</p>
                      ) : (
                        <ul aria-label="Top lead recommendations" className="ai-recommendation-list">
                          {(recommendations?.topLeads ?? []).map((lead: any) => (
                            <li key={lead.id} className="ai-recommendation-item">
                              <div className="ai-recommendation-header">
                                <span>{lead.id}</span>
                                <span style={{ color: "var(--accent)" }}>{(Number(lead.score) * 100).toFixed(0)}% Match</span>
                              </div>
                              <p className="ai-recommendation-reason">{lead.reason}</p>
                              <ConfidenceBar score={Number(lead.score)} />
                            </li>
                          ))}
                        </ul>
                      )}
                    </article>
                    <article className="card">
                      <h3 style={{ margin: "0 0 0.5rem", fontSize: "1rem" }}>AI: Top Applicants</h3>
                      {recommendations?.models?.applicants && (
                        <p className="ai-model-tag">
                          Model: {recommendations.models.applicants}
                        </p>
                      )}
                      {(recommendations?.topApplicants ?? []).length === 0 ? (
                        <p className="empty-state">No applicant recommendations available.</p>
                      ) : (
                        <ul aria-label="Top applicant recommendations" className="ai-recommendation-list">
                          {(recommendations?.topApplicants ?? []).map((applicant: any) => (
                            <li key={applicant.id} className="ai-recommendation-item">
                              <div className="ai-recommendation-header">
                                <span>{applicant.id}</span>
                                <span style={{ color: "var(--accent-purple)" }}>{(Number(applicant.score) * 100).toFixed(0)}% Fit</span>
                              </div>
                              <p className="ai-recommendation-reason">{applicant.reason}</p>
                              <ConfidenceBar score={Number(applicant.score)} />
                            </li>
                          ))}
                        </ul>
                      )}
                    </article>
                    <TaskList />
                  </section>
                </>
              )}
            </div>
          )}

          {activeTab === "analytics" && (
            <div role="tabpanel" id="panel-analytics" aria-labelledby="tab-analytics">
              <AdvancedAnalytics />
            </div>
          )}

          {activeTab === "plugins" && (
            <div role="tabpanel" id="panel-plugins" aria-labelledby="tab-plugins">
              <PluginSetup />
            </div>
          )}

          {activeTab === "organization" && (
            <div role="tabpanel" id="panel-organization" aria-labelledby="tab-organization">
              <OrganizationManager />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
