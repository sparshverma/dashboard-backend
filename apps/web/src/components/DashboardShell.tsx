"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { clearTokens, fetchWithAuth } from "../lib/auth";
import { AdvancedAnalytics } from "./AdvancedAnalytics";
import { DashboardWidgetRegistry } from "./DashboardWidgetRegistry";
import { PluginSetup } from "./PluginSetup";
import { OrganizationManager } from "./OrganizationManager";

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
  const [salesForecast, setSalesForecast] = useState<any>(null);
  const [recommendations, setRecommendations] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("overview");

  useEffect(() => {
    async function load() {
      try {
        const [salesRes, forecastRes, hiringRes, recsRes] = await Promise.all([
          fetchWithAuth(`${API_BASE}/api/analytics/sales-trend`, {}, TENANT),
          fetchWithAuth(`${API_BASE}/api/analytics/sales-forecast`, {}, TENANT),
          fetchWithAuth(`${API_BASE}/api/analytics/hiring-funnel`, {}, TENANT),
          fetchWithAuth(`${API_BASE}/api/analytics/recommendations`, {}, TENANT),
        ]);

        if ([salesRes, forecastRes, hiringRes, recsRes].some((response) => response.status === 401 || response.status === 403)) {
          clearTokens();
          window.location.replace("/");
          return;
        }

        if (!salesRes.ok || !forecastRes.ok || !hiringRes.ok || !recsRes.ok) {
          setError("One or more dashboard requests failed. Please check connectivity.");
          setLoading(false);
          return;
        }

        const [salesData, forecastData, hiringData, recsData] = await Promise.all([
          salesRes.json(),
          forecastRes.json(),
          hiringRes.json(),
          recsRes.json(),
        ]);

        setSalesTrend(salesData);
        setSalesForecast(forecastData);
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

          <div className="sidebar-section-divider">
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
          <button className="theme-toggle" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === "light" ? "🌙 Dark Mode" : "☀️ Light Mode"}
          </button>
        </div>
      </aside>

      {/* ── Main ── */}
      <main className="dashboard-main" role="main">
        <header className="dashboard-header">
          <h1>{tabs.find((t) => t.key === activeTab)?.label}</h1>
          <div className="header-actions">
            <Link href={BILLING_ROUTE}>
              <button className="user-profile-btn">Profile</button>
            </Link>
          </div>
        </header>

        <div id="main-content">
          {activeTab === "overview" && (
            <div role="tabpanel" id="panel-overview" aria-labelledby="tab-overview">
              {loading ? (
                <div className="loading-skeleton" aria-busy="true" aria-label="Loading dashboard data">
                  <div className="skeleton-row">
                    <div className="skeleton-block skeleton-block--short" />
                    <div className="skeleton-block skeleton-block--short" />
                    <div className="skeleton-block skeleton-block--short" />
                  </div>
                  <div className="skeleton-row">
                    <div className="skeleton-block skeleton-block--tall" />
                    <div className="skeleton-block skeleton-block--tall" />
                  </div>
                </div>
              ) : error ? (
                <section className="card error-card" role="alert">
                  <h2>Dashboard Error</h2>
                  <p>{error}</p>
                  <button onClick={() => window.location.reload()}>Retry</button>
                </section>
              ) : (
                <DashboardWidgetRegistry
                  context={{
                    salesTrend,
                    hiringFunnel,
                    salesForecast,
                    recommendations,
                  }}
                />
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
