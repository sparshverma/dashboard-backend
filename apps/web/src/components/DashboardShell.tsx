"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  BarChart3,
  BriefcaseBusiness,
  Building2,
  ChevronDown,
  ChevronRight,
  Handshake,
  LayoutDashboard,
  UserSearch,
  UsersRound,
} from "lucide-react";
import { API_BASE, clearSessionCache, fetchWithAuth } from "../lib/auth";
import { AdvancedAnalytics } from "./AdvancedAnalytics";
import { DashboardWidgetRegistry } from "./DashboardWidgetRegistry";
import { PluginSetup } from "./PluginSetup";
import { OrganizationManager } from "./OrganizationManager";
const BILLING_ROUTE = "/billing" as const;

const crmLinks = [
  { href: "/crm/deals" as const, label: "Deals", icon: Handshake },
  { href: "/crm/contacts" as const, label: "Contacts", icon: UserSearch },
  { href: "/crm/companies" as const, label: "Companies", icon: Building2 },
];

const mainNav = [
  { key: "home", label: "Desktop Home", icon: LayoutDashboard },
  { key: "plugins", label: "Plug-ins", icon: BriefcaseBusiness },
  { key: "organization", label: "Organization", icon: Building2 },
] as const;

const panelTitles: Record<string, string> = {
  home: "Desktop Home",
  "sales-analytics": "Sales Analytics",
  "hiring-analytics": "Hiring Analytics",
  plugins: "Plugins",
  organization: "Organization",
};

const ONBOARDING_REFRESH_STORAGE_KEY = "zitboard-onboarding-config-updated-at";

type OnboardingStatusResponse = {
  steps?: Array<{ stepKey: string; payload: Record<string, unknown> }>;
};

type AnalyticsDiagnostic = {
  ok?: boolean;
  partial?: boolean;
  errorCode?: string;
  message?: string;
  sourceKey?: string;
};

type DashboardWarning = {
  label: string;
  errorCode?: string;
  message?: string;
};

type SourceSummary = {
  salesSource: string;
  hiringSource: string;
  salesCurrencyCode: string;
};

const DEFAULT_SOURCE_SUMMARY: SourceSummary = {
  salesSource: "Not configured",
  hiringSource: "Not configured",
  salesCurrencyCode: "USD",
};

function getStepPayload(status: OnboardingStatusResponse | null, stepKey: string) {
  const payload = status?.steps?.find((step) => step.stepKey === stepKey)?.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return {} as Record<string, unknown>;
  }
  return payload;
}

function toSourceSummary(status: OnboardingStatusResponse | null): SourceSummary {
  const sales = getStepPayload(status, "sales-required");
  const hiring = getStepPayload(status, "hiring-required");

  return {
    salesSource: typeof sales.source === "string" && sales.source.trim() ? sales.source.trim() : DEFAULT_SOURCE_SUMMARY.salesSource,
    hiringSource: typeof hiring.source === "string" && hiring.source.trim() ? hiring.source.trim() : DEFAULT_SOURCE_SUMMARY.hiringSource,
    salesCurrencyCode: typeof sales.currency === "string" && sales.currency.trim() ? sales.currency.trim().toUpperCase() : DEFAULT_SOURCE_SUMMARY.salesCurrencyCode,
  };
}

function isAnalyticsDiagnostic(value: unknown): value is AnalyticsDiagnostic {
  return typeof value === "object" && value !== null;
}

function toDashboardWarning(label: string, value: unknown): DashboardWarning | null {
  if (!isAnalyticsDiagnostic(value)) return null;

  if (value.ok === false || value.partial === true || value.errorCode || value.message) {
    return {
      label,
      errorCode: value.errorCode,
      message: value.message,
    };
  }

  return null;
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
  const [salesForecast, setSalesForecast] = useState<any>(null);
  const [recommendations, setRecommendations] = useState<any>(null);
  const [sourceSummary, setSourceSummary] = useState<SourceSummary>(DEFAULT_SOURCE_SUMMARY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<DashboardWarning[]>([]);
  const [activePanel, setActivePanel] = useState<"home" | "sales-analytics" | "hiring-analytics" | "plugins" | "organization">("home");
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    if (activePanel === "sales-analytics" || activePanel === "hiring-analytics") {
      setAnalyticsOpen(true);
    }
  }, [activePanel]);

  useEffect(() => {
    const refreshFromProfileSave = () => setRefreshToken((current) => current + 1);
    const refreshFromStorage = (event: StorageEvent) => {
      if (event.key === ONBOARDING_REFRESH_STORAGE_KEY) {
        setRefreshToken((current) => current + 1);
      }
    };

    window.addEventListener("zitboard:onboarding-config-updated", refreshFromProfileSave);
    window.addEventListener("storage", refreshFromStorage);

    return () => {
      window.removeEventListener("zitboard:onboarding-config-updated", refreshFromProfileSave);
      window.removeEventListener("storage", refreshFromStorage);
    };
  }, []);

  useEffect(() => {
    async function load() {
      try {
        const [salesRes, forecastRes, hiringRes, recsRes, onboardingRes] = await Promise.all([
          fetchWithAuth(`${API_BASE}/analytics/sales-trend`, {}),
          fetchWithAuth(`${API_BASE}/analytics/sales-forecast`, {}),
          fetchWithAuth(`${API_BASE}/analytics/hiring-funnel`, {}),
          fetchWithAuth(`${API_BASE}/analytics/recommendations`, {}),
          fetchWithAuth(`${API_BASE}/onboarding/status`, {}),
        ]);

        if ([salesRes, forecastRes, hiringRes, recsRes, onboardingRes].some((response) => response.status === 401 || response.status === 403)) {
          clearSessionCache();
          window.location.replace("/");
          return;
        }

        // Treat every non-200 analytics response as a degraded envelope so the
        // dashboard renders with per-widget warnings instead of a fatal error card.
        // Only surface a fatal error if the onboarding endpoint is also down.
        const safeAnalyticsJson = async (response: Response): Promise<unknown> => {
          try {
            const data: unknown = await response.json();
            if (!response.ok) {
              const msg = isAnalyticsDiagnostic(data) ? (data.message ?? `HTTP ${response.status}`) : `HTTP ${response.status}`;
              return { ok: false, partial: true, errorCode: "DATA_UNAVAILABLE", message: msg } satisfies AnalyticsDiagnostic;
            }
            return data;
          } catch {
            return { ok: false, partial: true, errorCode: "DATA_UNAVAILABLE", message: `HTTP ${response.status}` } satisfies AnalyticsDiagnostic;
          }
        };

        const safeOnboardingJson = async (response: Response): Promise<OnboardingStatusResponse | null> => {
          if (!response.ok) return null;
          try { return await response.json() as OnboardingStatusResponse; } catch { return null; }
        };

        const [salesData, forecastData, hiringData, recsData, onboardingStatus] = await Promise.all([
          safeAnalyticsJson(salesRes),
          safeAnalyticsJson(forecastRes),
          safeAnalyticsJson(hiringRes),
          safeAnalyticsJson(recsRes),
          safeOnboardingJson(onboardingRes),
        ]);

        const allAnalyticsFailed = [salesData, forecastData, hiringData, recsData].every(
          (d) => isAnalyticsDiagnostic(d) && d.ok === false,
        );
        if (allAnalyticsFailed && !onboardingStatus) {
          setError("Dashboard data could not be loaded. Please check connectivity.");
          setLoading(false);
          return;
        }

        setError(null);

        const nextWarnings = [
          toDashboardWarning("Sales trend", salesData),
          toDashboardWarning("Sales forecast", forecastData),
          toDashboardWarning("Hiring funnel", hiringData),
          toDashboardWarning("Recommendations", recsData),
        ].filter((warning): warning is DashboardWarning => Boolean(warning));
        setWarnings(nextWarnings);

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const anyField = (data: unknown, ...fields: string[]): string => {
          if (!data || typeof data !== "object") return "";
          for (const f of fields) { const v = (data as Record<string, unknown>)[f]; if (typeof v === "string" && v) return v; }
          return "";
        };

        if (onboardingStatus) {
          const onboardingSummary = toSourceSummary(onboardingStatus);
          setSourceSummary({
            ...onboardingSummary,
            salesCurrencyCode:
              onboardingSummary.salesCurrencyCode ||
              (anyField(salesData, "currencyCode") || anyField(forecastData, "currencyCode") || anyField(recsData, "salesCurrencyCode") || "USD").toUpperCase(),
          });
        } else {
          setSourceSummary((current) => ({
            ...current,
            salesCurrencyCode:
              (anyField(salesData, "currencyCode") || anyField(forecastData, "currencyCode") || anyField(recsData, "salesCurrencyCode") || current.salesCurrencyCode || "USD").toUpperCase(),
          }));
        }

        setSalesTrend(toDashboardWarning("Sales trend", salesData) ? null : salesData);
        setSalesForecast(toDashboardWarning("Sales forecast", forecastData) ? null : forecastData);
        setHiringFunnel(toDashboardWarning("Hiring funnel", hiringData) ? null : hiringData);
        setRecommendations(toDashboardWarning("Recommendations", recsData) ? null : recsData);
      } catch (err) {
        setError("Failed to load dashboard data. Is the API running?");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [refreshToken]);

  const isAnalyticsActive = activePanel === "sales-analytics" || activePanel === "hiring-analytics";
  const activeTitle = panelTitles[activePanel];

  /* ── Render ── */
  return (
    <div className="dashboard-root">
      {/* ── Sidebar ── */}
      <aside className="dashboard-sidebar">
        <a href="https://www.zitboard.dev" className="sidebar-logo" aria-label="Go to ZitBoard home">
          <Image src="/logo_nobg.webp" alt="ZitBoard Logo" width={44} height={44} priority />
          <span>ZitBoard</span>
        </a>

        <nav className="sidebar-nav" aria-label="Dashboard sections">
          <div className="sidebar-nav-group">
            {mainNav.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  className={`sidebar-link ${activePanel === item.key ? "active" : ""}`}
                  onClick={() => setActivePanel(item.key)}
                  aria-current={activePanel === item.key ? "page" : undefined}
                >
                  <span className="sidebar-link-icon"><Icon size={18} strokeWidth={2.1} /></span>
                  <span className="sidebar-link-label">{item.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              className={`sidebar-link sidebar-link--toggle ${isAnalyticsActive ? "active" : ""}`}
              onClick={() => setAnalyticsOpen((open) => !open)}
              aria-controls="analytics-branch-menu"
            >
              <span className="sidebar-link-icon"><BarChart3 size={18} strokeWidth={2.1} /></span>
              <span className="sidebar-link-label">Analytics</span>
              <span className="sidebar-link-caret" aria-hidden="true">
                {analyticsOpen ? <ChevronDown size={16} strokeWidth={2.1} /> : <ChevronRight size={16} strokeWidth={2.1} />}
              </span>
            </button>

            {analyticsOpen && (
              <div className="sidebar-submenu" id="analytics-branch-menu" role="group" aria-label="Analytics branches">
                <button
                  type="button"
                  className={`sidebar-link sidebar-link--nested ${activePanel === "sales-analytics" ? "active" : ""}`}
                  onClick={() => setActivePanel("sales-analytics")}
                  aria-current={activePanel === "sales-analytics" ? "page" : undefined}
                >
                  <span className="sidebar-link-icon"><LayoutDashboard size={17} strokeWidth={2.1} /></span>
                  <span className="sidebar-link-label">Sales analytics</span>
                </button>
                <button
                  type="button"
                  className={`sidebar-link sidebar-link--nested ${activePanel === "hiring-analytics" ? "active" : ""}`}
                  onClick={() => setActivePanel("hiring-analytics")}
                  aria-current={activePanel === "hiring-analytics" ? "page" : undefined}
                >
                  <span className="sidebar-link-icon"><UsersRound size={17} strokeWidth={2.1} /></span>
                  <span className="sidebar-link-label">Hiring analytics</span>
                </button>
              </div>
            )}
          </div>

          <div className="sidebar-section-divider">
            <span className="sidebar-section-label">CRM</span>
            {crmLinks.map((link) => {
              const Icon = link.icon;
              return (
                <Link key={link.href} href={link.href} className="sidebar-link sidebar-link-secondary">
                  <span className="sidebar-link-icon"><Icon size={17} strokeWidth={2.1} /></span>
                  <span className="sidebar-link-label">{link.label}</span>
                </Link>
              );
            })}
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
          <h1>{activeTitle}</h1>
          <div className="header-actions">
            <Link href={BILLING_ROUTE}>
              <button className="user-profile-btn">Profile</button>
            </Link>
          </div>
        </header>

        <div id="main-content">
          {activePanel === "home" && (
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
                <>
                  {warnings.length > 0 && (
                    <section className="card error-card" role="status" aria-live="polite">
                      <h2>Partial Dashboard Availability</h2>
                      <p>Some dashboard widgets are temporarily degraded, but the rest of the workspace is still usable.</p>
                      <ul className="dashboard-insight-list dashboard-insight-list--compact">
                        {warnings.map((warning) => (
                          <li key={`${warning.label}:${warning.errorCode || warning.message || "warning"}`}>
                            <strong>{warning.label}:</strong> {warning.message || warning.errorCode || "Temporarily unavailable"}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                  <div className="dashboard-source-summary" aria-label="Configured integration sources">
                    <span className="dashboard-source-pill">Sales source: {sourceSummary.salesSource}</span>
                    <span className="dashboard-source-pill">
                      Sales currency: {sourceSummary.salesSource === DEFAULT_SOURCE_SUMMARY.salesSource ? "Not detected yet" : sourceSummary.salesCurrencyCode}
                    </span>
                    <span className="dashboard-source-pill">Hiring source: {sourceSummary.hiringSource}</span>
                  </div>
                  <DashboardWidgetRegistry
                    context={{
                      salesCurrencyCode: sourceSummary.salesCurrencyCode,
                      salesTrend,
                      hiringFunnel,
                      salesForecast,
                      recommendations,
                    }}
                  />
                </>
              )}
            </div>
          )}

          {activePanel === "sales-analytics" && (
            <div role="tabpanel" id="panel-analytics" aria-labelledby="tab-analytics">
              <AdvancedAnalytics mode="sales" />
            </div>
          )}

          {activePanel === "hiring-analytics" && (
            <div role="tabpanel" id="panel-hiring-analytics" aria-labelledby="tab-hiring-analytics">
              <AdvancedAnalytics mode="hiring" />
            </div>
          )}

          {activePanel === "plugins" && (
            <div role="tabpanel" id="panel-plugins" aria-labelledby="tab-plugins">
              <PluginSetup />
            </div>
          )}

          {activePanel === "organization" && (
            <div role="tabpanel" id="panel-organization" aria-labelledby="tab-organization">
              <OrganizationManager />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
