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
import { AdvancedAnalytics } from "./AdvancedAnalytics";
import { HomeAnalyticsSummary } from "./HomeAnalyticsSummary";
import { TaskList } from "./TaskList";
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
  const [activePanel, setActivePanel] = useState<"home" | "sales-analytics" | "hiring-analytics" | "plugins" | "organization">("home");
  const [analyticsOpen, setAnalyticsOpen] = useState(false);

  useEffect(() => {
    if (activePanel === "sales-analytics" || activePanel === "hiring-analytics") {
      setAnalyticsOpen(true);
    }
  }, [activePanel]);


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
              <HomeAnalyticsSummary />
              <TaskList />
              <section className="chatbot-placeholder" aria-label="AI chatbot — coming soon">
                <span className="chatbot-placeholder__icon" aria-hidden="true">✦</span>
                <h2 className="chatbot-placeholder__title">AI Assistant</h2>
                <p className="chatbot-placeholder__desc">Your AI-powered chatbot is coming soon. Ask questions about your sales pipeline, hiring funnel, and operations — right here.</p>
                <span className="chatbot-placeholder__badge">Coming soon</span>
              </section>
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
