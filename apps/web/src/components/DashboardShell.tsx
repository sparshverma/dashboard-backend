"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Building2,
  ChevronDown,
  ChevronRight,
  Handshake,
  LayoutDashboard,
  Moon,
  Sun,
  UserSearch,
  UsersRound,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { AdvancedAnalytics } from "./AdvancedAnalytics";
import { HomeAnalyticsSummary } from "./HomeAnalyticsSummary";
import { TaskList } from "./TaskList";
import { OrganizationManager } from "./OrganizationManager";
import { ChatWidget } from "./ChatWidget";
import { InlineAssistantPanel } from "./InlineAssistantPanel";
const BILLING_ROUTE = "/billing" as const;

const crmLinks = [
  { href: "/crm/deals" as const, label: "Deals", icon: Handshake },
  { href: "/crm/contacts" as const, label: "Contacts", icon: UserSearch },
  { href: "/crm/companies" as const, label: "Companies", icon: Building2 },
];

const mainNav = [
  { key: "home", label: "Desktop Home", icon: LayoutDashboard },
  { key: "organization", label: "Organization", icon: Building2 },
] as const;

const panelTitles: Record<string, string> = {
  home: "Desktop Home",
  "sales-analytics": "Sales Analytics",
  "hiring-analytics": "Hiring Analytics",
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

  /* ── Collapsible Sidebar ── */
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("zitboard-sidebar-collapsed");
    if (saved === "true") {
      setCollapsed(true);
    }
  }, []);

  const toggleCollapse = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem("zitboard-sidebar-collapsed", String(next));
  };

  /* ── Data ── */
  const pathname = usePathname();
  const [activePanel, setActivePanel] = useState<"home" | "sales-analytics" | "hiring-analytics" | "organization">("home");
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
      <aside className={`dashboard-sidebar ${collapsed ? "collapsed" : ""}`}>
        <div className="sidebar-header">
          <Link href="/" className="sidebar-logo-link" aria-label="Go to ZitBoard home">
            <Image src="/logo_nobg.webp" alt="ZitBoard Logo" width={38} height={38} priority />
            <span className="sidebar-logo-text">ZitBoard</span>
          </Link>
          <button
            type="button"
            className="sidebar-collapse-toggle"
            onClick={toggleCollapse}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <PanelLeftOpen size={18} strokeWidth={2.5} style={{ color: "var(--ink)" }} />
            ) : (
              <PanelLeftClose size={18} strokeWidth={2.5} style={{ color: "var(--ink)" }} />
            )}
          </button>
        </div>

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
              title={collapsed ? "Analytics" : undefined}
            >
              <span className="sidebar-link-icon"><BarChart3 size={18} strokeWidth={2.1} /></span>
              <span className="sidebar-link-label">Analytics</span>
              {!collapsed && (
                <span className="sidebar-link-caret" aria-hidden="true">
                  {analyticsOpen ? <ChevronDown size={16} strokeWidth={2.1} /> : <ChevronRight size={16} strokeWidth={2.1} />}
                </span>
              )}
            </button>

            {analyticsOpen && (
              <div className="sidebar-submenu" id="analytics-branch-menu" role="group" aria-label="Analytics branches">
                <button
                  type="button"
                  className={`sidebar-link sidebar-link--nested ${activePanel === "sales-analytics" ? "active" : ""}`}
                  onClick={() => setActivePanel("sales-analytics")}
                  aria-current={activePanel === "sales-analytics" ? "page" : undefined}
                  title={collapsed ? "Sales analytics" : undefined}
                >
                  <span className="sidebar-link-icon"><LayoutDashboard size={17} strokeWidth={2.1} /></span>
                  <span className="sidebar-link-label">Sales analytics</span>
                </button>
                <button
                  type="button"
                  className={`sidebar-link sidebar-link--nested ${activePanel === "hiring-analytics" ? "active" : ""}`}
                  onClick={() => setActivePanel("hiring-analytics")}
                  aria-current={activePanel === "hiring-analytics" ? "page" : undefined}
                  title={collapsed ? "Hiring analytics" : undefined}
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
              const isActive = pathname === link.href || pathname.startsWith(link.href + "/");
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`sidebar-link${isActive ? " active" : ""}`}
                  aria-current={isActive ? "page" : undefined}
                >
                  <span className="sidebar-link-icon"><Icon size={17} strokeWidth={2.1} /></span>
                  <span className="sidebar-link-label">{link.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>

        <div className="sidebar-footer-card" style={{ display: "flex", justifyContent: collapsed ? "center" : "stretch", width: "100%" }}>
          <button
            className="theme-toggle"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            style={collapsed ? { width: "42px", height: "42px", padding: 0, borderRadius: "50%", flexShrink: 0 } : { width: "100%", borderRadius: "10px" }}
          >
            {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
            {!collapsed && <span style={{ marginLeft: "0.5rem" }}>{theme === "light" ? "Light Mode" : "Dark Mode"}</span>}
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
              <div className="home-bottom-grid">
                <TaskList />
                <InlineAssistantPanel />
              </div>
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

          {activePanel === "organization" && (
            <div role="tabpanel" id="panel-organization" aria-labelledby="tab-organization">
              <OrganizationManager />
            </div>
          )}
        </div>
      </main>
      {activePanel !== "home" && <ChatWidget alwaysShow />}
    </div>
  );
}
