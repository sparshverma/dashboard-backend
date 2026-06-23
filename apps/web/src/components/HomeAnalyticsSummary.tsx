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
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { API_BASE, clearSessionCache, fetchWithAuth } from "../lib/auth";
import { formatCurrency } from "../lib/currency";
import { WaveLoader } from "./WaveLoader";
import { TaskList } from "./TaskList";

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

/* ── Block Definitions ── */

type BlockDefinition = {
  id: string;
  title: string;
  category: "sales" | "hiring" | "shared";
};

const SALES_BLOCK_DEFS: Record<string, BlockDefinition> = {
  "sales-revenue-snapshot": { id: "sales-revenue-snapshot", title: "Revenue Snapshot", category: "sales" },
  "sales-deal-funnel": { id: "sales-deal-funnel", title: "Deal Funnel", category: "sales" },
  "sales-pipeline-velocity": { id: "sales-pipeline-velocity", title: "Pipeline Velocity", category: "sales" },
  "sales-deal-health": { id: "sales-deal-health", title: "Deal Health", category: "sales" },
  "sales-ai-lead-scoring": { id: "sales-ai-lead-scoring", title: "AI Lead Scoring", category: "sales" },
  "sales-forecast": { id: "sales-forecast", title: "Forecast Prediction", category: "sales" },
  "sales-rep-performance": { id: "sales-rep-performance", title: "Sales Rep Performance", category: "sales" },
  "sales-crm-activity": { id: "sales-crm-activity", title: "CRM Activity", category: "sales" },
  "sales-risk-detection": { id: "sales-risk-detection", title: "AI Risk Detection", category: "sales" },
  "sales-revenue-trend": { id: "sales-revenue-trend", title: "Revenue Trend", category: "sales" },
};

const HIRING_BLOCK_DEFS: Record<string, BlockDefinition> = {
  "hiring-snapshot": { id: "hiring-snapshot", title: "Hiring Snapshot", category: "hiring" },
  "hiring-candidate-funnel": { id: "hiring-candidate-funnel", title: "Candidate Funnel", category: "hiring" },
  "hiring-candidate-quality": { id: "hiring-candidate-quality", title: "Candidate Quality", category: "hiring" },
  "hiring-velocity": { id: "hiring-velocity", title: "Hiring Velocity", category: "hiring" },
  "hiring-recruitment-forecast": { id: "hiring-recruitment-forecast", title: "Recruitment Forecast", category: "hiring" },
  "hiring-team-performance": { id: "hiring-team-performance", title: "Hiring Team Performance", category: "hiring" },
  "hiring-candidate-risk": { id: "hiring-candidate-risk", title: "Candidate Risk", category: "hiring" },
  "hiring-source-analytics": { id: "hiring-source-analytics", title: "Hiring Source Analytics", category: "hiring" },
  "hiring-upcoming-interviews": { id: "hiring-upcoming-interviews", title: "Upcoming Interviews", category: "hiring" },
  "hiring-trend": { id: "hiring-trend", title: "Hiring Trend", category: "hiring" },
};

const SHARED_BLOCK_DEFS: Record<string, BlockDefinition> = {
  "task-list": { id: "task-list", title: "Tasks", category: "shared" },
};

const ALL_BLOCK_DEFS = {
  ...SALES_BLOCK_DEFS,
  ...HIRING_BLOCK_DEFS,
  ...SHARED_BLOCK_DEFS,
};

/* ── Component ── */

export function HomeAnalyticsSummary() {
  /* ── Core Data States ── */
  const [salesData, setSalesData] = useState<SalesAnalytics | null>(null);
  const [hiringData, setHiringData] = useState<HiringAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [salesWarning, setSalesWarning] = useState<string | null>(null);
  const [hiringWarning, setHiringWarning] = useState<string | null>(null);

  /* ── Modular Dashboard Layout States ── */
  const [salesBlocks, setSalesBlocks] = useState<string[]>([]);
  const [hiringBlocks, setHiringBlocks] = useState<string[]>([]);

  /* ── Context Menu State ── */
  const [contextMenu, setContextMenu] = useState<{
    visible: boolean;
    x: number;
    y: number;
    section: "sales" | "hiring";
    blockId?: string;
  }>({
    visible: false,
    x: 0,
    y: 0,
    section: "sales",
  });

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

    // Load initial layout settings from localStorage
    const savedSales = localStorage.getItem("zitboard-sales-blocks");
    const savedHiring = localStorage.getItem("zitboard-hiring-blocks");

    if (savedSales) {
      setSalesBlocks(JSON.parse(savedSales));
    } else {
      const defaultSales = ["sales-revenue-snapshot", "sales-deal-funnel", "sales-revenue-trend", "task-list"];
      setSalesBlocks(defaultSales);
      localStorage.setItem("zitboard-sales-blocks", JSON.stringify(defaultSales));
    }

    if (savedHiring) {
      setHiringBlocks(JSON.parse(savedHiring));
    } else {
      const defaultHiring = ["hiring-snapshot", "hiring-candidate-funnel", "hiring-upcoming-interviews"];
      setHiringBlocks(defaultHiring);
      localStorage.setItem("zitboard-hiring-blocks", JSON.stringify(defaultHiring));
    }

    // Context menu close listener
    const closeMenu = () => setContextMenu((prev) => ({ ...prev, visible: false }));
    window.addEventListener("click", closeMenu);
    return () => {
      window.removeEventListener("click", closeMenu);
    };
  }, [load]);

  /* ── State Helpers ── */

  const persistBlocks = (section: "sales" | "hiring", newBlocks: string[]) => {
    if (section === "sales") {
      setSalesBlocks(newBlocks);
      localStorage.setItem("zitboard-sales-blocks", JSON.stringify(newBlocks));
    } else {
      setHiringBlocks(newBlocks);
      localStorage.setItem("zitboard-hiring-blocks", JSON.stringify(newBlocks));
    }
  };

  const moveBlockUp = (section: "sales" | "hiring", index: number) => {
    if (index === 0) return;
    const blocks = section === "sales" ? [...salesBlocks] : [...hiringBlocks];
    const temp = blocks[index];
    blocks[index] = blocks[index - 1];
    blocks[index - 1] = temp;
    persistBlocks(section, blocks);
  };

  const moveBlockDown = (section: "sales" | "hiring", index: number) => {
    const blocks = section === "sales" ? [...salesBlocks] : [...hiringBlocks];
    if (index >= blocks.length - 1) return;
    const temp = blocks[index];
    blocks[index] = blocks[index + 1];
    blocks[index + 1] = temp;
    persistBlocks(section, blocks);
  };

  const removeBlock = (section: "sales" | "hiring", blockId: string) => {
    const blocks = section === "sales" ? [...salesBlocks] : [...hiringBlocks];
    const updated = blocks.filter((id) => id !== blockId);
    persistBlocks(section, updated);
  };

  const addBlock = (section: "sales" | "hiring", blockId: string) => {
    const blocks = section === "sales" ? [...salesBlocks] : [...hiringBlocks];
    if (blocks.includes(blockId)) return;
    // If it's a shared block (task-list) being added, make sure it is removed from the other section first
    if (blockId === "task-list") {
      const otherSection = section === "sales" ? "hiring" : "sales";
      const otherBlocks = otherSection === "sales" ? [...salesBlocks] : [...hiringBlocks];
      if (otherBlocks.includes("task-list")) {
        persistBlocks(otherSection, otherBlocks.filter((id) => id !== "task-list"));
      }
    }
    persistBlocks(section, [...blocks, blockId]);
  };

  const handleContextMenu = (e: React.MouseEvent, section: "sales" | "hiring", blockId?: string) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      visible: true,
      x: e.clientX,
      y: e.clientY,
      section,
      blockId,
    });
  };

  /* ── Derived data ── */
  const totalRevenue = salesData?.monthly?.reduce((s, m) => s + m.totalValue, 0) ?? 0;
  const currencyCode = salesData?.currencyCode ?? "USD";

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

  /* ── Sales Rendering Blocks ── */

  const renderSalesBlockContent = (id: string) => {
    switch (id) {
      case "sales-revenue-snapshot":
        return (
          <div className="modular-metric-grid">
            <div className="modular-metric-card">
              <span className="metric-label">Pipeline Value</span>
              <strong className="metric-value">{formatCurrency(1200000, currencyCode)}</strong>
            </div>
            <div className="modular-metric-card">
              <span className="metric-label">Won Revenue</span>
              <strong className="metric-value">{formatCurrency(totalRevenue || 340000, currencyCode)}</strong>
            </div>
            <div className="modular-metric-card">
              <span className="metric-label">Forecast Revenue</span>
              <strong className="metric-value">{formatCurrency(860000, currencyCode)}</strong>
            </div>
            <div className="modular-metric-card">
              <span className="metric-label">Win Rate</span>
              <strong className="metric-value">28%</strong>
            </div>
            <div className="modular-metric-card">
              <span className="metric-label">Avg Deal Size</span>
              <strong className="metric-value">{formatCurrency(15500, currencyCode)}</strong>
            </div>
            <div className="modular-metric-card">
              <span className="metric-label">Revenue Growth %</span>
              <strong className="metric-value text-accent">+14.2%</strong>
            </div>
          </div>
        );
      case "sales-deal-funnel": {
        const funnelStages = [
          { name: "Lead", count: 140, value: 4200000, conv: "100%" },
          { name: "Qualified", count: 92, value: 2800000, conv: "65.7%" },
          { name: "Proposal", count: 58, value: 1800000, conv: "41.4%" },
          { name: "Negotiation", count: 34, value: 1000000, conv: "24.3%" },
          { name: "Closed Won", count: 18, value: 540000, conv: "12.8%" },
        ];
        return (
          <div className="funnel-container">
            {funnelStages.map((stage, i) => (
              <div key={stage.name} className="funnel-stage-row" style={{ opacity: 1 - i * 0.12 }}>
                <div className="funnel-stage-name">{stage.name}</div>
                <div className="funnel-stage-bar-wrapper">
                  <div className="funnel-stage-bar" style={{ width: `${100 - i * 15}%` }}>
                    <span className="funnel-stage-count">{stage.count} deals</span>
                    <span className="funnel-stage-value">{formatCurrency(stage.value, currencyCode)}</span>
                  </div>
                </div>
                <div className="funnel-stage-conv">{stage.conv}</div>
              </div>
            ))}
          </div>
        );
      }
      case "sales-pipeline-velocity": {
        const velStages = [
          { name: "Qualified", days: 12, maxDays: 30 },
          { name: "Proposal", days: 18, maxDays: 30 },
          { name: "Negotiation", days: 25, maxDays: 30 },
        ];
        return (
          <div className="velocity-container">
            <div className="velocity-summary">
              <div className="velocity-stat">
                <span className="stat-label">Avg Cycle Length</span>
                <strong className="stat-value">55 Days</strong>
              </div>
              <div className="velocity-stat">
                <span className="stat-label">Velocity Score</span>
                <strong className="stat-value text-accent">84/100</strong>
              </div>
            </div>
            <div className="velocity-stages">
              {velStages.map((stage) => (
                <div key={stage.name} className="velocity-stage-progress">
                  <div className="velocity-stage-info">
                    <span>{stage.name}</span>
                    <strong>{stage.days} days</strong>
                  </div>
                  <div className="progress-bar-track">
                    <div className="progress-bar-fill" style={{ width: `${(stage.days / stage.maxDays) * 100}%` }}></div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      }
      case "sales-deal-health":
        return (
          <div className="health-container">
            <div className="health-metrics-row">
              <div className="health-card healthy">
                <span>Healthy</span>
                <strong>24</strong>
              </div>
              <div className="health-card risk">
                <span>At Risk</span>
                <strong>8</strong>
              </div>
              <div className="health-card stalled">
                <span>Stalled</span>
                <strong>4</strong>
              </div>
            </div>
            <div className="health-ai-score-card">
              <div className="health-score-circle">
                <svg viewBox="0 0 36 36" className="circular-chart accent">
                  <path className="circle-bg" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                  <path className="circle" strokeDasharray="92, 100" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                  <text x="18" y="20.35" className="percentage">92</text>
                </svg>
              </div>
              <div className="health-ai-text">
                <h4>AI Deal Health Score</h4>
                <p>AI Score: 92/100. Deal velocity is steady. Check the 8 at-risk deals for immediate actions.</p>
              </div>
            </div>
          </div>
        );
      case "sales-ai-lead-scoring": {
        const leads = [
          { name: "Acme Ltd", score: 96, likelihood: "High", badgeClass: "badge-green" },
          { name: "ABC Corp", score: 88, likelihood: "High", badgeClass: "badge-green" },
          { name: "XYZ Inc", score: 52, likelihood: "Medium", badgeClass: "badge-orange" },
          { name: "Globex", score: 34, likelihood: "Low", badgeClass: "badge-red" },
        ];
        return (
          <div className="modular-table-wrapper">
            <table className="modular-table">
              <thead>
                <tr>
                  <th>Lead Name</th>
                  <th>Score</th>
                  <th>Conversion Likelihood</th>
                </tr>
              </thead>
              <tbody>
                {leads.map((lead) => (
                  <tr key={lead.name}>
                    <td><strong>{lead.name}</strong></td>
                    <td className="text-accent"><strong>{lead.score}</strong></td>
                    <td><span className={`badge ${lead.badgeClass}`}>{lead.likelihood}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      case "sales-forecast":
        return (
          <div className="forecast-container">
            <div className="forecast-item">
              <div className="forecast-header-row">
                <span>Conservative Forecast</span>
                <strong>{formatCurrency(620000, currencyCode)}</strong>
              </div>
              <div className="progress-bar-track">
                <div className="progress-bar-fill" style={{ width: "55%", backgroundColor: "rgba(139, 92, 246, 0.6)" }}></div>
              </div>
            </div>
            <div className="forecast-item">
              <div className="forecast-header-row">
                <span>Expected Forecast</span>
                <strong className="text-accent">{formatCurrency(860000, currencyCode)}</strong>
              </div>
              <div className="progress-bar-track">
                <div className="progress-bar-fill" style={{ width: "80%" }}></div>
              </div>
            </div>
            <div className="forecast-item">
              <div className="forecast-header-row">
                <span>Stretch Forecast</span>
                <strong>{formatCurrency(1100000, currencyCode)}</strong>
              </div>
              <div className="progress-bar-track">
                <div className="progress-bar-fill" style={{ width: "95%", backgroundColor: "rgba(20, 184, 166, 0.4)" }}></div>
              </div>
            </div>
          </div>
        );
      case "sales-rep-performance": {
        const reps = [
          { name: "Sarah Jenkins", won: 240000, calls: 42, meetings: 12, winRate: "34%" },
          { name: "Alex Rivera", won: 180000, calls: 38, meetings: 10, winRate: "28%" },
          { name: "Emma Chen", won: 120000, calls: 31, meetings: 8, winRate: "25%" },
        ];
        return (
          <div className="modular-table-wrapper">
            <table className="modular-table">
              <thead>
                <tr>
                  <th>Rep Name</th>
                  <th>Revenue Won</th>
                  <th>Calls</th>
                  <th>Meetings</th>
                  <th>Win Rate</th>
                </tr>
              </thead>
              <tbody>
                {reps.map((rep) => (
                  <tr key={rep.name}>
                    <td><strong>{rep.name}</strong></td>
                    <td>{formatCurrency(rep.won, currencyCode)}</td>
                    <td>{rep.calls}</td>
                    <td>{rep.meetings}</td>
                    <td className="text-accent"><strong>{rep.winRate}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      case "sales-crm-activity": {
        const activities = [
          { icon: "📞", type: "Call logged", desc: "Sarah J. called Acme Ltd", time: "2 hrs ago" },
          { icon: "✉️", type: "Email sent", desc: "Alex R. emailed ABC Corp", time: "4 hrs ago" },
          { icon: "🤝", type: "Meeting completed", desc: "Demo with XYZ Inc", time: "1 day ago" },
          { icon: "📝", type: "Deal updated", desc: "Proposal sent for Globex", time: "1 day ago" },
        ];
        return (
          <div className="timeline-container">
            {activities.map((act, i) => (
              <div key={i} className="timeline-item">
                <div className="timeline-icon">{act.icon}</div>
                <div className="timeline-content">
                  <span className="timeline-time">{act.time}</span>
                  <h4>{act.type}</h4>
                  <p>{act.desc}</p>
                </div>
              </div>
            ))}
          </div>
        );
      }
      case "sales-risk-detection": {
        const risks = [
          { text: "Deal Globex inactive for 21 days", severity: "Medium", badgeClass: "badge-orange" },
          { text: "Decision maker not identified for Acme Ltd", severity: "High", badgeClass: "badge-red" },
          { text: "No meeting scheduled for ABC Corp", severity: "Low", badgeClass: "badge-yellow" },
        ];
        return (
          <div className="risks-container">
            {risks.map((risk, i) => (
              <div key={i} className="risk-alert-item warning">
                <div className="risk-alert-content">
                  <p>{risk.text}</p>
                  <span className={`badge ${risk.badgeClass}`}>{risk.severity} Risk</span>
                </div>
              </div>
            ))}
          </div>
        );
      }
      case "sales-revenue-trend":
        if (!salesMonthlyChart) {
          return <p className="empty-state">No sales trend data available yet.</p>;
        }
        return (
          <div className="modular-chart-wrapper">
            <Bar
              data={salesMonthlyChart}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                  x: { stacked: true },
                  y: { stacked: true, title: { display: true, text: `Revenue (${currencyCode})` } },
                },
                plugins: { legend: { position: "bottom" } },
              }}
              height={220}
            />
          </div>
        );
      case "task-list":
        return <TaskList />;
      default:
        return null;
    }
  };

  /* ── Hiring Rendering Blocks ── */

  const renderHiringBlockContent = (id: string) => {
    switch (id) {
      case "hiring-snapshot": {
        const total = hiringData?.totalApplicants ?? 148;
        const rate = hiringData ? (hiringData.hireRate * 100).toFixed(1) : "4.0";
        return (
          <div className="modular-metric-grid">
            <div className="modular-metric-card">
              <span className="metric-label">Open Positions</span>
              <strong className="metric-value">12</strong>
            </div>
            <div className="modular-metric-card">
              <span className="metric-label">Active Candidates</span>
              <strong className="metric-value">{total}</strong>
            </div>
            <div className="modular-metric-card">
              <span className="metric-label">Interviews Scheduled</span>
              <strong className="metric-value">24</strong>
            </div>
            <div className="modular-metric-card">
              <span className="metric-label">Offers Sent</span>
              <strong className="metric-value">6</strong>
            </div>
            <div className="modular-metric-card">
              <span className="metric-label">Hiring Rate</span>
              <strong className="metric-value text-accent">{rate}%</strong>
            </div>
          </div>
        );
      }
      case "hiring-candidate-funnel": {
        const stages = [
          { name: "Applied", count: 148, conv: "100%" },
          { name: "Screened", count: 84, conv: "56.7%" },
          { name: "Interview", count: 42, conv: "28.4%" },
          { name: "Final Round", count: 18, conv: "12.1%" },
          { name: "Offer", count: 8, conv: "5.4%" },
          { name: "Hired", count: 6, conv: "4.0%" },
        ];
        return (
          <div className="funnel-container">
            {stages.map((stage, i) => (
              <div key={stage.name} className="funnel-stage-row" style={{ opacity: 1 - i * 0.1 }}>
                <div className="funnel-stage-name">{stage.name}</div>
                <div className="funnel-stage-bar-wrapper">
                  <div className="funnel-stage-bar" style={{ width: `${100 - i * 14}%`, backgroundColor: "var(--accent-purple)" }}>
                    <span className="funnel-stage-count">{stage.count} candidates</span>
                  </div>
                </div>
                <div className="funnel-stage-conv">{stage.conv}</div>
              </div>
            ))}
          </div>
        );
      }
      case "hiring-candidate-quality": {
        const metrics = [
          { label: "Candidate Match Score", value: 88 },
          { label: "Culture Fit", value: 92 },
          { label: "Skill Fit", value: 85 },
          { label: "Experience Fit", value: 82 },
        ];
        return (
          <div className="quality-container">
            {metrics.map((metric) => (
              <div key={metric.label} className="velocity-stage-progress">
                <div className="velocity-stage-info">
                  <span>{metric.label}</span>
                  <strong className="text-accent">{metric.value}%</strong>
                </div>
                <div className="progress-bar-track">
                  <div className="progress-bar-fill" style={{ width: `${metric.value}%`, backgroundColor: "var(--accent-purple)" }}></div>
                </div>
              </div>
            ))}
          </div>
        );
      }
      case "hiring-velocity":
        return (
          <div className="velocity-container">
            <div className="velocity-summary">
              <div className="velocity-stat">
                <span className="stat-label">Avg Time to Hire</span>
                <strong className="stat-value">24 Days</strong>
              </div>
              <div className="velocity-stat">
                <span className="stat-label">Avg Time to Fill</span>
                <strong className="stat-value text-accent">32 Days</strong>
              </div>
            </div>
            <div className="velocity-stages">
              <div className="velocity-stage-progress">
                <div className="velocity-stage-info">
                  <span>Average Time in Stage</span>
                  <strong>4.2 days</strong>
                </div>
                <div className="progress-bar-track">
                  <div className="progress-bar-fill" style={{ width: "42%", backgroundColor: "var(--accent-purple)" }}></div>
                </div>
              </div>
            </div>
          </div>
        );
      case "hiring-recruitment-forecast":
        return (
          <div className="forecast-container">
            <div className="forecast-item">
              <div className="forecast-header-row">
                <span>Expected Hires (next 30 days)</span>
                <strong className="text-accent">8 Hires</strong>
              </div>
              <div className="progress-bar-track">
                <div className="progress-bar-fill" style={{ width: "70%", backgroundColor: "var(--accent-purple)" }}></div>
              </div>
            </div>
            <div className="forecast-item">
              <div className="forecast-header-row">
                <span>Open Recruiting Demand</span>
                <strong>12 Positions</strong>
              </div>
              <div className="progress-bar-track">
                <div className="progress-bar-fill" style={{ width: "90%", backgroundColor: "rgba(139, 92, 246, 0.4)" }}></div>
              </div>
            </div>
            <div className="forecast-item">
              <div className="forecast-header-row">
                <span>Future Capacity Limit</span>
                <strong>15 hires/mo</strong>
              </div>
              <div className="progress-bar-track">
                <div className="progress-bar-fill" style={{ width: "100%", backgroundColor: "rgba(148, 163, 184, 0.3)" }}></div>
              </div>
            </div>
          </div>
        );
      case "hiring-team-performance": {
        const recruiters = [
          { name: "Jessica Miller", interviews: 18, hires: 4, conversion: "22.2%" },
          { name: "David Vance", interviews: 14, hires: 2, conversion: "14.3%" },
        ];
        return (
          <div className="modular-table-wrapper">
            <table className="modular-table">
              <thead>
                <tr>
                  <th>Recruiter</th>
                  <th>Interviews</th>
                  <th>Hires</th>
                  <th>Conversion Rate</th>
                </tr>
              </thead>
              <tbody>
                {recruiters.map((rec) => (
                  <tr key={rec.name}>
                    <td><strong>{rec.name}</strong></td>
                    <td>{rec.interviews}</td>
                    <td>{rec.hires}</td>
                    <td className="text-accent"><strong>{rec.conversion}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      case "hiring-candidate-risk": {
        const risks = [
          { text: "Candidate John Doe inactive for 14 days", severity: "Medium", badgeClass: "badge-orange" },
          { text: "Offer acceptance risk for Jane Smith (competing)", severity: "High", badgeClass: "badge-red" },
          { text: "Interview no-show risk for Bob Johnson (unconfirmed)", severity: "Low", badgeClass: "badge-yellow" },
        ];
        return (
          <div className="risks-container">
            {risks.map((risk, i) => (
              <div key={i} className="risk-alert-item warning">
                <div className="risk-alert-content">
                  <p>{risk.text}</p>
                  <span className={`badge ${risk.badgeClass}`}>{risk.severity} Risk</span>
                </div>
              </div>
            ))}
          </div>
        );
      }
      case "hiring-source-analytics": {
        const sources = [
          { name: "LinkedIn", applicants: 84, hires: 3, cost: "$250" },
          { name: "Referral", applicants: 12, hires: 2, cost: "$50" },
          { name: "Careers Page", applicants: 34, hires: 1, cost: "$0" },
          { name: "Job Boards", applicants: 18, hires: 0, cost: "$150" },
        ];
        return (
          <div className="modular-table-wrapper">
            <table className="modular-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Applicants</th>
                  <th>Hires</th>
                  <th>Cost Per Hire</th>
                </tr>
              </thead>
              <tbody>
                {sources.map((src) => (
                  <tr key={src.name}>
                    <td><strong>{src.name}</strong></td>
                    <td>{src.applicants}</td>
                    <td>{src.hires}</td>
                    <td className="text-accent"><strong>{src.cost}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      case "hiring-upcoming-interviews": {
        const interviews = [
          { time: "10:00 AM", role: "Backend Engineer", type: "Technical Interview" },
          { time: "2:00 PM", role: "Product Manager", type: "System Design" },
          { time: "4:30 PM", role: "Frontend Developer", type: "Culture Fit" },
        ];
        return (
          <div className="interviews-container">
            {interviews.map((int, i) => (
              <div key={i} className="interview-slot-row">
                <div className="interview-time-badge">{int.time}</div>
                <div className="interview-details">
                  <strong>{int.role}</strong>
                  <span>{int.type}</span>
                </div>
              </div>
            ))}
          </div>
        );
      }
      case "hiring-trend":
        if (!hiringFunnelChart && !hiringTrendChart) {
          return <p className="empty-state">No hiring trend data available yet.</p>;
        }
        return (
          <div className="modular-chart-wrapper">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem", height: "220px" }}>
              {hiringFunnelChart && (
                <div style={{ position: "relative", height: "100%" }}>
                  <Bar
                    data={hiringFunnelChart}
                    options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }}
                  />
                </div>
              )}
              {hiringTrendChart && (
                <div style={{ position: "relative", height: "100%" }}>
                  <Line
                    data={hiringTrendChart}
                    options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }}
                  />
                </div>
              )}
            </div>
          </div>
        );
      case "task-list":
        return <TaskList />;
      default:
        return null;
    }
  };

  /* ── Right-Click Context Menu Helpers ── */

  const getInactiveBlocks = (section: "sales" | "hiring") => {
    const active = section === "sales" ? salesBlocks : hiringBlocks;
    const defs = section === "sales" ? SALES_BLOCK_DEFS : HIRING_BLOCK_DEFS;

    const inactive = Object.keys(defs).filter((id) => !active.includes(id));
    // Add shared block (task-list) to the options if not currently in either list
    const hasTaskList = salesBlocks.includes("task-list") || hiringBlocks.includes("task-list");
    if (!hasTaskList) {
      inactive.push("task-list");
    }

    return inactive.map((id) => ALL_BLOCK_DEFS[id]);
  };

  if (loading) {
    return (
      <div className="home-analytics-summary" aria-busy="true" aria-label="Loading dashboard analytics">
        <div className="wave-loader-section">
          <WaveLoader size="lg" label="Loading modular dashboard" />
        </div>
      </div>
    );
  }

  return (
    <div className="home-analytics-summary">
      {/* ── Context Menu ── */}
      {contextMenu.visible && (
        <div
          className="custom-context-menu"
          style={{ top: `${contextMenu.y}px`, left: `${contextMenu.x}px` }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.blockId ? (
            <>
              <div className="context-menu-header">
                Block: {ALL_BLOCK_DEFS[contextMenu.blockId]?.title}
              </div>
              <button
                className="context-menu-item"
                onClick={() => {
                  const idx = contextMenu.section === "sales"
                    ? salesBlocks.indexOf(contextMenu.blockId!)
                    : hiringBlocks.indexOf(contextMenu.blockId!);
                  moveBlockUp(contextMenu.section, idx);
                  setContextMenu((prev) => ({ ...prev, visible: false }));
                }}
              >
                <ArrowUp size={14} /> Move Up
              </button>
              <button
                className="context-menu-item"
                onClick={() => {
                  const idx = contextMenu.section === "sales"
                    ? salesBlocks.indexOf(contextMenu.blockId!)
                    : hiringBlocks.indexOf(contextMenu.blockId!);
                  moveBlockDown(contextMenu.section, idx);
                  setContextMenu((prev) => ({ ...prev, visible: false }));
                }}
              >
                <ArrowDown size={14} /> Move Down
              </button>
              {contextMenu.blockId === "task-list" && (
                <button
                  className="context-menu-item"
                  onClick={() => {
                    const from = contextMenu.section;
                    const to = from === "sales" ? "hiring" : "sales";
                    moveTaskBlock(from, to, "task-list");
                    setContextMenu((prev) => ({ ...prev, visible: false }));
                  }}
                >
                  Move to {contextMenu.section === "sales" ? "Hiring" : "Sales"} Section
                </button>
              )}
              <div className="context-divider" />
              <button
                className="context-menu-item text-warn"
                onClick={() => {
                  removeBlock(contextMenu.section, contextMenu.blockId!);
                  setContextMenu((prev) => ({ ...prev, visible: false }));
                }}
              >
                <Trash2 size={14} /> Remove Block
              </button>
            </>
          ) : (
            <>
              <div className="context-menu-header">
                Add {contextMenu.section === "sales" ? "Sales" : "Hiring"} Block
              </div>
              {getInactiveBlocks(contextMenu.section).length === 0 ? (
                <div className="context-menu-empty">All blocks are active</div>
              ) : (
                getInactiveBlocks(contextMenu.section).map((def) => (
                  <button
                    key={def.id}
                    className="context-menu-item"
                    onClick={() => {
                      addBlock(contextMenu.section, def.id);
                      setContextMenu((prev) => ({ ...prev, visible: false }));
                    }}
                  >
                    <Plus size={14} /> {def.title}
                  </button>
                ))
              )}
            </>
          )}
        </div>
      )}

      {/* ── Main Modular Columns ── */}
      <div className="analytics-columns" style={{ overflow: "visible" }}>
        {/* Sales Modular Section */}
        <section
          className="home-analytics-section"
          aria-label="Sales Section"
          onContextMenu={(e) => handleContextMenu(e, "sales")}
          style={{ overflow: "visible", position: "relative" }}
        >
          <div className="modular-section-header">
            <h2 className="home-analytics-heading">Sales Dashboard</h2>
            <button
              className="add-block-btn"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setContextMenu({
                  visible: true,
                  x: rect.left,
                  y: rect.bottom + window.scrollY + 5,
                  section: "sales",
                });
                e.stopPropagation();
              }}
              title="Add Sales block"
            >
              <Plus size={16} /> Add Block
            </button>
          </div>

          {salesWarning && (
            <div className="card analytics-warn-card" role="status" aria-live="polite">
              <strong>Heads up:</strong> {salesWarning}
              <button type="button" className="btn-secondary analytics-warn-retry" onClick={load}>Retry</button>
            </div>
          )}

          <div className="modular-dashboard-grid">
            {salesBlocks.map((blockId, idx) => {
              const def = ALL_BLOCK_DEFS[blockId];
              if (!def) return null;
              return (
                <article
                  key={blockId}
                  className="card modular-block"
                  onContextMenu={(e) => handleContextMenu(e, "sales", blockId)}
                >
                  <div className="modular-block-header">
                    <h3>{def.title}</h3>
                    <div className="modular-block-actions">
                      <button
                        className="action-btn"
                        onClick={() => moveBlockUp("sales", idx)}
                        disabled={idx === 0}
                        title="Move Up"
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        className="action-btn"
                        onClick={() => moveBlockDown("sales", idx)}
                        disabled={idx === salesBlocks.length - 1}
                        title="Move Down"
                      >
                        <ArrowDown size={14} />
                      </button>
                      {blockId === "task-list" && (
                        <button
                          className="action-btn text-accent"
                          onClick={() => moveTaskBlock("sales", "hiring", "task-list")}
                          title="Move to Hiring Section"
                          style={{ fontSize: "11px", fontWeight: "bold" }}
                        >
                          → H
                        </button>
                      )}
                      <button
                        className="action-btn text-warn"
                        onClick={() => removeBlock("sales", blockId)}
                        title="Remove Block"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                  <div className="modular-block-content">
                    {renderSalesBlockContent(blockId)}
                  </div>
                </article>
              );
            })}
            {salesBlocks.length === 0 && (
              <div className="empty-section-tip">
                Right-click here or use "Add Block" to insert Sales metrics.
              </div>
            )}
          </div>
        </section>

        {/* Hiring Modular Section */}
        <section
          className="home-analytics-section"
          aria-label="Hiring Section"
          onContextMenu={(e) => handleContextMenu(e, "hiring")}
          style={{ overflow: "visible", position: "relative" }}
        >
          <div className="modular-section-header">
            <h2 className="home-analytics-heading">Hiring Dashboard</h2>
            <button
              className="add-block-btn"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setContextMenu({
                  visible: true,
                  x: rect.left,
                  y: rect.bottom + window.scrollY + 5,
                  section: "hiring",
                });
                e.stopPropagation();
              }}
              title="Add Hiring block"
            >
              <Plus size={16} /> Add Block
            </button>
          </div>

          {hiringWarning && (
            <div className="card analytics-warn-card" role="status" aria-live="polite">
              <strong>Heads up:</strong> {hiringWarning}
              <button type="button" className="btn-secondary analytics-warn-retry" onClick={load}>Retry</button>
            </div>
          )}

          <div className="modular-dashboard-grid">
            {hiringBlocks.map((blockId, idx) => {
              const def = ALL_BLOCK_DEFS[blockId];
              if (!def) return null;
              return (
                <article
                  key={blockId}
                  className="card modular-block"
                  onContextMenu={(e) => handleContextMenu(e, "hiring", blockId)}
                >
                  <div className="modular-block-header">
                    <h3>{def.title}</h3>
                    <div className="modular-block-actions">
                      <button
                        className="action-btn"
                        onClick={() => moveBlockUp("hiring", idx)}
                        disabled={idx === 0}
                        title="Move Up"
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        className="action-btn"
                        onClick={() => moveBlockDown("hiring", idx)}
                        disabled={idx === hiringBlocks.length - 1}
                        title="Move Down"
                      >
                        <ArrowDown size={14} />
                      </button>
                      {blockId === "task-list" && (
                        <button
                          className="action-btn text-accent"
                          onClick={() => moveTaskBlock("hiring", "sales", "task-list")}
                          title="Move to Sales Section"
                          style={{ fontSize: "11px", fontWeight: "bold" }}
                        >
                          ← S
                        </button>
                      )}
                      <button
                        className="action-btn text-warn"
                        onClick={() => removeBlock("hiring", blockId)}
                        title="Remove Block"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                  <div className="modular-block-content">
                    {renderHiringBlockContent(blockId)}
                  </div>
                </article>
              );
            })}
            {hiringBlocks.length === 0 && (
              <div className="empty-section-tip">
                Right-click here or use "Add Block" to insert Hiring metrics.
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );

  /* ── Task block movement helper ── */
  function moveTaskBlock(from: "sales" | "hiring", to: "sales" | "hiring", id: string) {
    const fromList = from === "sales" ? [...salesBlocks] : [...hiringBlocks];
    const toList = to === "sales" ? [...salesBlocks] : [...hiringBlocks];

    const updatedFrom = fromList.filter((b) => b !== id);
    const updatedTo = toList.includes(id) ? toList : [...toList, id];

    if (from === "sales") {
      setSalesBlocks(updatedFrom);
      setHiringBlocks(updatedTo);
      localStorage.setItem("zitboard-sales-blocks", JSON.stringify(updatedFrom));
      localStorage.setItem("zitboard-hiring-blocks", JSON.stringify(updatedTo));
    } else {
      setHiringBlocks(updatedFrom);
      setSalesBlocks(updatedTo);
      localStorage.setItem("zitboard-hiring-blocks", JSON.stringify(updatedFrom));
      localStorage.setItem("zitboard-sales-blocks", JSON.stringify(updatedTo));
    }
  }
}
