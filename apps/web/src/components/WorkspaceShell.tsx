"use client";

import { ReactNode, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { Building2, Handshake, LayoutDashboard, UserCircle2, UserSearch, Sun, Moon, ChevronLeft, ChevronRight } from "lucide-react";

type WorkspaceNavItem = {
  href: "/" | "/crm/deals" | "/crm/contacts" | "/crm/companies" | "/billing";
  label: string;
  icon: LucideIcon;
  exact?: boolean;
};

const NAV_ITEMS: WorkspaceNavItem[] = [
  { href: "/", label: "Desktop Home", icon: LayoutDashboard, exact: true },
  { href: "/crm/deals", label: "Deals", icon: Handshake },
  { href: "/crm/contacts", label: "Contacts", icon: UserSearch },
  { href: "/crm/companies", label: "Companies", icon: Building2 },
  { href: "/billing", label: "Profile", icon: UserCircle2, exact: true },
];

type WorkspaceShellProps = {
  children: ReactNode;
};

export function WorkspaceShell({ children }: WorkspaceShellProps) {
  const pathname = usePathname() || "/";
  const [theme, setTheme] = useState<"light" | "dark">("light");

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

  return (
    <div className="dashboard-root">
      <aside className={`dashboard-sidebar ${collapsed ? "collapsed" : ""}`}>
        <div className="sidebar-header">
          <Link href="/" className="sidebar-logo-link" aria-label="Go to ZitBoard home">
            <Image src="/logo_nobg.webp" alt="ZitBoard Logo" width={38} height={38} priority />
            {!collapsed && <span className="sidebar-logo-text">ZitBoard</span>}
          </Link>
          <button
            type="button"
            className="sidebar-collapse-toggle"
            onClick={toggleCollapse}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <ChevronRight size={18} strokeWidth={2.5} style={{ color: "var(--ink)" }} />
            ) : (
              <ChevronLeft size={18} strokeWidth={2.5} style={{ color: "var(--ink)" }} />
            )}
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Workspace sections">
          <div className="sidebar-nav-group">
            <span className="sidebar-section-label">Workspace</span>
            {NAV_ITEMS.map((item) => {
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

        <div className="sidebar-footer-card" style={{ display: "flex", justifyContent: collapsed ? "center" : "stretch", width: "100%" }}>
          <button
            className="theme-toggle"
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            style={collapsed ? { width: "42px", height: "42px", padding: 0, borderRadius: "50%", flexShrink: 0 } : { width: "100%", borderRadius: "10px" }}
          >
            {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
            {!collapsed && <span style={{ marginLeft: "0.5rem" }}>{theme === "light" ? "Light Mode" : "Dark Mode"}</span>}
          </button>
        </div>
      </aside>

      <div className="dashboard-route-shell">{children}</div>
    </div>
  );
}