"use client";

import { ReactNode, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { Building2, Handshake, LayoutDashboard, UserCircle2, UserSearch, Sun, Moon } from "./Icons";
import { ArrowLeftIcon, ArrowRightIcon } from "@heroicons/react/24/outline";
import { ensureSessionProfile, SessionProfile } from "../lib/auth";

type WorkspaceNavItem = {
  href: "/" | "/crm/deals" | "/crm/contacts" | "/crm/companies" | "/billing";
  label: string;
  icon: React.ComponentType<any>;
  exact?: boolean;
};

const workspaceLinks: WorkspaceNavItem[] = [
  { href: "/", label: "Desktop Home", icon: LayoutDashboard, exact: true },
];

const crmLinks: WorkspaceNavItem[] = [
  { href: "/crm/deals", label: "Deals", icon: Handshake },
  { href: "/crm/contacts", label: "Contacts", icon: UserSearch },
  { href: "/crm/companies", label: "Companies", icon: Building2 },
];

const settingsLinks: WorkspaceNavItem[] = [
  { href: "/billing", label: "Profile", icon: UserCircle2, exact: true },
];

type WorkspaceShellProps = {
  children: ReactNode;
};

export function WorkspaceShell({ children }: WorkspaceShellProps) {
  const pathname = usePathname() || "/";
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [profile, setProfile] = useState<SessionProfile | null>(null);

  useEffect(() => {
    ensureSessionProfile().then((prof) => {
      if (prof) setProfile(prof);
    });
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem("zitboard-theme") as "light" | "dark" | null;
    if (saved) {
      setTheme(saved);
      document.documentElement.setAttribute("data-theme", saved);
      return;
    }

    const isDark =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
    const initial = isDark ? "dark" : "light";
    setTheme(initial);
    document.documentElement.setAttribute("data-theme", initial);
  }, []);

  const activeItem = useMemo(() => {
    if (pathname.startsWith("/crm/deals")) return "/crm/deals";
    if (pathname.startsWith("/crm/contacts")) return "/crm/contacts";
    if (pathname.startsWith("/crm/companies")) return "/crm/companies";
    if (pathname.startsWith("/billing") || pathname.startsWith("/pricing") || pathname.startsWith("/checkout")) return "/billing";
    return "/";
  }, [pathname]);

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

  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    localStorage.setItem("zitboard-theme", next);
    document.documentElement.setAttribute("data-theme", next);
  };

  const fullName = profile?.fullName || "Alex Rivers";
  const email = profile?.email || "alex@zitboard.com";
  const initials = fullName
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="dashboard-root">
      <aside className={`dashboard-sidebar ${collapsed ? "collapsed" : ""}`}>
        <div className="sidebar-header">
          <Link href="/" className="sidebar-logo-link" aria-label="Go to ZitBoard home">
            <div className="sidebar-logo-circle">
              <Image src="/logo_nobg.webp" alt="ZitBoard Logo" width={26} height={26} priority />
            </div>
            <span className="sidebar-logo-text">ZitBoard</span>
          </Link>
          <button
            type="button"
            className="sidebar-collapse-toggle"
            onClick={toggleCollapse}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <ArrowRightIcon width={16} height={16} strokeWidth={2.5} />
            ) : (
              <ArrowLeftIcon width={16} height={16} strokeWidth={2.5} />
            )}
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Workspace sections">
          <div className="sidebar-nav-group">
            <span className="sidebar-section-label">Workspace</span>
            {workspaceLinks.map((item) => {
              const Icon = item.icon;
              const isActive = item.exact === true ? activeItem === item.href : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`sidebar-link ${isActive ? "active" : ""}`}
                  aria-current={isActive ? "page" : undefined}
                >
                  <span className="sidebar-link-icon">
                    <Icon size={18} strokeWidth={2.1} />
                  </span>
                  <span className="sidebar-link-label">{item.label}</span>
                </Link>
              );
            })}
          </div>

          <div className="sidebar-section-divider">
            <span className="sidebar-section-label">CRM Tools</span>
            {crmLinks.map((item) => {
              const Icon = item.icon;
              const isActive = item.exact === true ? activeItem === item.href : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`sidebar-link ${isActive ? "active" : ""}`}
                  aria-current={isActive ? "page" : undefined}
                >
                  <span className="sidebar-link-icon">
                    <Icon size={18} strokeWidth={2.1} />
                  </span>
                  <span className="sidebar-link-label">{item.label}</span>
                </Link>
              );
            })}
          </div>

          <div className="sidebar-section-divider">
            <span className="sidebar-section-label">Settings</span>
            {settingsLinks.map((item) => {
              const Icon = item.icon;
              const isActive = item.exact === true ? activeItem === item.href : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`sidebar-link ${isActive ? "active" : ""}`}
                  aria-current={isActive ? "page" : undefined}
                >
                  <span className="sidebar-link-icon">
                    <Icon size={18} strokeWidth={2.1} />
                  </span>
                  <span className="sidebar-link-label">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>

        <div className="sidebar-footer-wrapper">
          {!collapsed && (
            <div className="sidebar-cta-card">
              <div className="cta-plan-title">Basic plan</div>
              <div className="cta-plan-desc">Our most popular plan for startups.</div>
              <Link href="/billing" className="cta-plan-link">
                Upgrade to Pro <span className="arrow">→</span>
              </Link>
            </div>
          )}

          <div className="sidebar-theme-toggle-row">
            <button
              className="theme-toggle"
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
            >
              {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
              <span className="theme-toggle-text">{theme === "light" ? "Light Mode" : "Dark Mode"}</span>
            </button>
          </div>

          <div className="sidebar-profile-footer">
            <div className="profile-avatar-badge" title={fullName}>
              {initials}
            </div>
            {!collapsed && (
              <div className="profile-text-details">
                <span className="profile-user-name">{fullName}</span>
                <span className="profile-user-email">{email}</span>
              </div>
            )}
          </div>
        </div>
      </aside>

      <div className="dashboard-route-shell">{children}</div>
    </div>
  );
}