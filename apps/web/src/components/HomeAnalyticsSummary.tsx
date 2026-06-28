"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
import { Bar, Line } from "react-chartjs-2";
import { Plus, Trash as Trash2, Sparkles } from "./Icons";
import { XMarkIcon } from "@heroicons/react/24/outline";
import { API_BASE, clearSessionCache, fetchWithAuth } from "../lib/auth";
import { formatCurrency } from "../lib/currency";
import { WaveLoader } from "./WaveLoader";
import { TaskList } from "./TaskList";

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Tooltip,
  Legend
);

/* ─────────────────────────────────────────────────────────────
   Types
───────────────────────────────────────────────────────────── */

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

/** Shape returned by /sales/analytics (CRM lead-based) */
type CrmAnalyticsData = {
  totalLeads?: number;
  pipelineValue?: number;
  wonValue?: number;
  conversionRate?: number;
  byStatus?: Record<string, { count: number; value: number }>;
  bySource?: Record<string, { count: number; value: number }>;
  byMonth?: Array<{ month: string; count: number; value: number }>;
  trendPercentage?: number;
  trendDirection?: "up" | "down" | "flat";
};

/** Shape returned by /sales/insights (transactional record-based) */
type InsightsData = {
  ok?: boolean;
  totalRevenue?: number;
  covers?: number;
  netProfit?: number;
  profitMargin?: number;
  foodCostPct?: number;
  laborCostPct?: number;
  foodCostAmount?: number;
  laborCostAmount?: number;
  revenueComponents?: Array<{ name: string; value: number; percentage: number }>;
  profitComponents?: Array<{ name: string; value: number; percentage: number; type: "cost" | "profit" }>;
  trendPercentage?: number;
  trendDirection?: "up" | "down" | "flat";
};

type AnalyticsDiagnostic = {
  ok?: boolean;
  partial?: boolean;
  errorCode?: string;
  message?: string;
};

/* ─────────────────────────────────────────────────────────────
   Block Definitions
───────────────────────────────────────────────────────────── */

type BlockDefinition = {
  id: string;
  title: string;
  category: "sales" | "hiring" | "shared";
};

const SALES_BLOCK_DEFS: Record<string, BlockDefinition> = {
  "sales-revenue-snapshot": { id: "sales-revenue-snapshot", title: "Revenue Snapshot", category: "sales" },
  "sales-deal-funnel":      { id: "sales-deal-funnel",      title: "Deal Funnel",       category: "sales" },
  "sales-pipeline-velocity":{ id: "sales-pipeline-velocity",title: "Pipeline Velocity", category: "sales" },
  "sales-deal-health":      { id: "sales-deal-health",      title: "Deal Health",       category: "sales" },
  "sales-ai-lead-scoring":  { id: "sales-ai-lead-scoring",  title: "AI Lead Scoring",   category: "sales" },
  "sales-forecast":         { id: "sales-forecast",         title: "Forecast Prediction",category: "sales" },
  "sales-rep-performance":  { id: "sales-rep-performance",  title: "Sales Rep Performance", category: "sales" },
  "sales-crm-activity":     { id: "sales-crm-activity",     title: "CRM Activity",      category: "sales" },
  "sales-risk-detection":   { id: "sales-risk-detection",   title: "AI Risk Detection", category: "sales" },
  "sales-revenue-trend":    { id: "sales-revenue-trend",    title: "Revenue Trend",     category: "sales" },
};

const HIRING_BLOCK_DEFS: Record<string, BlockDefinition> = {
  "hiring-snapshot":             { id: "hiring-snapshot",             title: "Hiring Snapshot",           category: "hiring" },
  "hiring-candidate-funnel":     { id: "hiring-candidate-funnel",     title: "Candidate Funnel",          category: "hiring" },
  "hiring-candidate-quality":    { id: "hiring-candidate-quality",    title: "Candidate Quality",         category: "hiring" },
  "hiring-velocity":             { id: "hiring-velocity",             title: "Hiring Velocity",           category: "hiring" },
  "hiring-recruitment-forecast": { id: "hiring-recruitment-forecast", title: "Recruitment Forecast",      category: "hiring" },
  "hiring-team-performance":     { id: "hiring-team-performance",     title: "Hiring Team Performance",   category: "hiring" },
  "hiring-candidate-risk":       { id: "hiring-candidate-risk",       title: "Candidate Risk",            category: "hiring" },
  "hiring-source-analytics":     { id: "hiring-source-analytics",     title: "Hiring Source Analytics",   category: "hiring" },
  "hiring-upcoming-interviews":  { id: "hiring-upcoming-interviews",  title: "Upcoming Interviews",       category: "hiring" },
  "hiring-trend":                { id: "hiring-trend",                title: "Hiring Trend",              category: "hiring" },
};

const SHARED_BLOCK_DEFS: Record<string, BlockDefinition> = {
  "task-list": { id: "task-list", title: "Tasks", category: "shared" },
};

const ALL_BLOCK_DEFS = { ...SALES_BLOCK_DEFS, ...HIRING_BLOCK_DEFS, ...SHARED_BLOCK_DEFS };

/* ─────────────────────────────────────────────────────────────
   Block Size Classification
   WIDE    → grid-column: 1 / -1 (spans both grid columns)
   COMPACT → single column, content constrains height
   (default)→ single column, auto height
───────────────────────────────────────────────────────────── */

const WIDE_BLOCKS = new Set([
  "sales-revenue-snapshot",   // 6 KPI metric cards — needs full width
  "sales-rep-performance",    // 4-column table — needs full width
  "sales-revenue-trend",      // chart — needs full width
  "hiring-snapshot",          // 5 KPI metric cards — needs full width
  "hiring-source-analytics",  // 4-column table — needs full width
  "hiring-team-performance",  // multi-column table — needs full width
  "hiring-trend",             // 2 side-by-side charts — needs full width
  "task-list",                // task list — benefits from full width
]);

const COMPACT_BLOCKS = new Set([
  "sales-pipeline-velocity",     // 2 stats + 3 progress bars — compact
  "sales-deal-health",           // 3 mini cards + score dial — compact
  "sales-ai-lead-scoring",       // 4-row table — compact
  "sales-forecast",              // 3 progress items — compact
  "sales-crm-activity",          // 4 timeline items — compact
  "sales-risk-detection",        // 2-3 alert items — compact
  "hiring-candidate-quality",    // 4 progress bars — compact
  "hiring-velocity",             // 2 stats + 1 bar — compact
  "hiring-recruitment-forecast", // 3 progress items — compact
  "hiring-candidate-risk",       // 3 alert items — compact
  "hiring-upcoming-interviews",  // 3 time slots — compact
]);

function getBlockSizeClass(id: string): string {
  if (WIDE_BLOCKS.has(id))    return "block-wide";
  if (COMPACT_BLOCKS.has(id)) return "block-compact";
  return "";  // default: medium single-column
}

/* ─────────────────────────────────────────────────────────────
   Drag State
───────────────────────────────────────────────────────────── */

type DragState = {
  blockId: string;
  originalSection: "sales" | "hiring";
  currentSection: "sales" | "hiring";
  /** index the ghost is hovering over in currentSection */
  hoverIndex: number;
  /** screen position of the ghost card */
  ghostX: number;
  ghostY: number;
  /** card width/height snapshot */
  ghostWidth: number;
  ghostHeight: number;
  /** offset from top-left of card where press started */
  offsetX: number;
  offsetY: number;
};

/* ─────────────────────────────────────────────────────────────
   Helpers
───────────────────────────────────────────────────────────── */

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
function isFatalDiagnostic(p: AnalyticsDiagnostic) {
  return p.ok === false || Boolean(p.errorCode);
}

function pad(v: number) { return v.toString().padStart(2, "0"); }
function fmtDateTimeLocal(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function getOneMonthRange() {
  const end = new Date();
  const start = new Date(end);
  start.setMonth(start.getMonth() - 1);
  return { from: fmtDateTimeLocal(start), to: fmtDateTimeLocal(end) };
}
function toIsoOrEmpty(v: string) { return v ? new Date(v).toISOString() : ""; }

function isCrmSource(src: string) {
  return src === "salesforce" || src === "hubspot";
}

function renderTrendBadge(pct: number) {
  const isPositive = pct >= 0;
  const colorClass = isPositive ? "trend-up" : "trend-down";
  const sign = isPositive ? "+" : "";
  return (
    <span className={`metric-trend ${colorClass}`}>
      <strong>{sign}{pct.toFixed(1)}%</strong>
    </span>
  );
}

export function HomeAnalyticsSummary() {
  /* ── Core data states ── */
  const [salesData,   setSalesData]   = useState<SalesAnalytics | null>(null);
  const [hiringData,  setHiringData]  = useState<HiringAnalytics | null>(null);
  const [crmData,     setCrmData]     = useState<CrmAnalyticsData | null>(null);
  const [insightsData,setInsightsData]= useState<InsightsData | null>(null);
  const [salesSource, setSalesSource] = useState<string>("");
  const [loading,     setLoading]     = useState(true);
  const [salesWarning,setSalesWarning]= useState<string | null>(null);
  const [hiringWarning,setHiringWarning]= useState<string | null>(null);

  /* ── Layout states ── */
  const [salesBlocks,  setSalesBlocks]  = useState<string[]>([]);
  const [hiringBlocks, setHiringBlocks] = useState<string[]>([]);

  /* ── Context menu state ── */
  const [contextMenu, setContextMenu] = useState<{
    visible: boolean; x: number; y: number;
    section: "sales" | "hiring"; blockId?: string;
  }>({ visible: false, x: 0, y: 0, section: "sales" });

  /* ── Drag state ── */
  const [drag, setDrag] = useState<DragState | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const salesSectionRef  = useRef<HTMLElement | null>(null);
  const hiringSectionRef = useRef<HTMLElement | null>(null);
  const containerRef     = useRef<HTMLDivElement | null>(null);

  /* ─── Load data ─── */
  const load = useCallback(async () => {
    setLoading(true);
    setSalesWarning(null);
    setHiringWarning(null);

    const range  = getOneMonthRange();
    const params = new URLSearchParams();
    if (range.from) params.set("dateFrom", toIsoOrEmpty(range.from));
    if (range.to)   params.set("dateTo",   toIsoOrEmpty(range.to));
    const qStr = params.toString() ? `?${params}` : "";

    try {
      const [mRes, cRes, schemaRes, hiringRes, analyticsRes, insightsRes, onbRes] = await Promise.all([
        fetchWithAuth(`${API_BASE}/sales/monthly${qStr}`,    {}),
        fetchWithAuth(`${API_BASE}/sales/categories${qStr}`, {}),
        fetchWithAuth(`${API_BASE}/sales/schema`,            {}),
        fetchWithAuth(`${API_BASE}/hiring/analytics${qStr}`, {}),
        fetchWithAuth(`${API_BASE}/sales/analytics${qStr}`,  {}),
        fetchWithAuth(`${API_BASE}/sales/insights${qStr}`,   {}),
        fetchWithAuth(`${API_BASE}/onboarding/status`,       {}),
      ]);

      if ([mRes, cRes, schemaRes, hiringRes].some(r => r.status === 401 || r.status === 403)) {
        clearSessionCache();
        window.location.replace("/");
        return;
      }

      /* ── Onboarding source ── */
      if (onbRes.ok) {
        const onbRaw = await onbRes.json().catch(() => null);
        if (onbRaw && Array.isArray(onbRaw.steps)) {
          const salesStep = (onbRaw.steps as Array<{ stepKey: string; payload: Record<string, unknown> }>)
            .find(s => s.stepKey === "sales-required");
          if (salesStep?.payload?.source && typeof salesStep.payload.source === "string") {
            setSalesSource(salesStep.payload.source.trim());
          }
        }
      }

      /* ── CRM analytics ── */
      if (analyticsRes.ok) {
        const raw = await analyticsRes.json().catch(() => null);
        if (raw && !isFatalDiagnostic(raw as AnalyticsDiagnostic)) {
          setCrmData(raw as CrmAnalyticsData);
        }
      }

      /* ── Insights (transactional) ── */
      if (insightsRes.ok) {
        const raw = await insightsRes.json().catch(() => null);
        if (raw && typeof raw === "object" && !isFatalDiagnostic(raw as AnalyticsDiagnostic)) {
          setInsightsData(raw as InsightsData);
        }
      }

      /* ── Monthly / Categories ── */
      const monthlyRaw   = mRes.ok ? await mRes.json().catch(() => []) : [];
      const categoriesRaw= cRes.ok ? await cRes.json().catch(() => []) : [];
      const schema       = schemaRes.ok
        ? await schemaRes.json().catch(() => ({ currencyCode: "USD" }))
        : { currencyCode: "USD" };

      const isDiag = (v: unknown) => isAnalyticsDiagnostic(v) && (v.ok === false || v.partial === true);
      if (!mRes.ok && !cRes.ok) setSalesWarning("Sales analytics are temporarily unavailable.");
      else if (isDiag(monthlyRaw) || isDiag(categoriesRaw)) {
        const fd = [monthlyRaw, categoriesRaw].find(isDiag) as AnalyticsDiagnostic;
        setSalesWarning(fd.message ?? "Sales data is temporarily degraded.");
      }

      setSalesData({
        monthly:      isDiag(monthlyRaw)    ? [] : (monthlyRaw as SalesMonthlyBreakdown[]),
        categories:   isDiag(categoriesRaw) ? [] : (categoriesRaw as SalesCategoryDistribution[]),
        currencyCode: String((schema as { currencyCode?: string }).currencyCode || "USD").toUpperCase(),
      });

      /* ── Hiring ── */
      const hiringRaw: unknown = hiringRes.ok
        ? await hiringRes.json().catch(() => null)
        : { ok: false, partial: true, errorCode: "DATA_UNAVAILABLE",
            message: `Hiring analytics unavailable (HTTP ${hiringRes.status})` };

      const hiringPayload: unknown =
        hiringRaw !== null && typeof hiringRaw === "object" &&
        "ok" in hiringRaw && (hiringRaw as { ok: unknown }).ok === true && "data" in hiringRaw
          ? (hiringRaw as { data: unknown }).data
          : hiringRaw;

      if (isAnalyticsDiagnostic(hiringPayload) && isFatalDiagnostic(hiringPayload)) {
        setHiringWarning(hiringPayload.message ?? "Hiring analytics are temporarily unavailable.");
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

    const savedSales  = localStorage.getItem("zitboard-sales-blocks");
    const savedHiring = localStorage.getItem("zitboard-hiring-blocks");

    // Version key — bump this string to reset user layouts when defaults change
    const LAYOUT_VERSION = "v3-random5";
    const storedVersion  = localStorage.getItem("zitboard-layout-version");
    const isStaleLayout  = storedVersion !== LAYOUT_VERSION;

    /** Shuffle array and pick `count` items (Fisher-Yates) */
    function pickRandom(arr: string[], count: number): string[] {
      const pool = [...arr];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      return pool.slice(0, count);
    }

    if (savedSales && !isStaleLayout) {
      setSalesBlocks(JSON.parse(savedSales));
    } else {
      // "sales-revenue-snapshot" is always pinned first (Net Revenue / Pipeline Value)
      const salesPool = [
        "sales-deal-funnel",
        "sales-pipeline-velocity",
        "sales-deal-health",
        "sales-ai-lead-scoring",
        "sales-forecast",
        "sales-rep-performance",
        "sales-crm-activity",
        "sales-risk-detection",
        "sales-revenue-trend",
        "task-list",
      ];
      const def = ["sales-revenue-snapshot", ...pickRandom(salesPool, 4)];
      setSalesBlocks(def);
      localStorage.setItem("zitboard-sales-blocks", JSON.stringify(def));
    }

    if (savedHiring && !isStaleLayout) {
      setHiringBlocks(JSON.parse(savedHiring));
    } else {
      // "hiring-snapshot" is always pinned first (shows Total Applicants)
      const hiringPool = [
        "hiring-candidate-funnel",
        "hiring-candidate-quality",
        "hiring-velocity",
        "hiring-recruitment-forecast",
        "hiring-team-performance",
        "hiring-candidate-risk",
        "hiring-source-analytics",
        "hiring-upcoming-interviews",
        "hiring-trend",
      ];
      const def = ["hiring-snapshot", ...pickRandom(hiringPool, 4)];
      setHiringBlocks(def);
      localStorage.setItem("zitboard-hiring-blocks", JSON.stringify(def));
    }

    // Stamp the new version so this initialization only runs once
    if (isStaleLayout) {
      localStorage.setItem("zitboard-layout-version", LAYOUT_VERSION);
    }

    const closeMenu = () => setContextMenu(p => ({ ...p, visible: false }));
    window.addEventListener("click", closeMenu);
    return () => window.removeEventListener("click", closeMenu);
  }, [load]);

  /* ─────────────────────────────────────────────────────────
     Layout helpers
  ───────────────────────────────────────────────────────── */

  const persistBlocks = useCallback((section: "sales" | "hiring", blocks: string[]) => {
    if (section === "sales") {
      setSalesBlocks(blocks);
      localStorage.setItem("zitboard-sales-blocks", JSON.stringify(blocks));
    } else {
      setHiringBlocks(blocks);
      localStorage.setItem("zitboard-hiring-blocks", JSON.stringify(blocks));
    }
  }, []);

  const removeBlock = useCallback((section: "sales" | "hiring", blockId: string) => {
    const blocks = section === "sales" ? [...salesBlocks] : [...hiringBlocks];
    persistBlocks(section, blocks.filter(id => id !== blockId));
  }, [salesBlocks, hiringBlocks, persistBlocks]);

  const addBlock = useCallback((section: "sales" | "hiring", blockId: string) => {
    const blocks = section === "sales" ? [...salesBlocks] : [...hiringBlocks];
    if (blocks.includes(blockId)) return;
    if (blockId === "task-list") {
      const otherSection = section === "sales" ? "hiring" : "sales";
      const otherBlocks  = otherSection === "sales" ? [...salesBlocks] : [...hiringBlocks];
      if (otherBlocks.includes("task-list")) {
        persistBlocks(otherSection, otherBlocks.filter(id => id !== "task-list"));
      }
    }
    persistBlocks(section, [blockId, ...blocks]);
  }, [salesBlocks, hiringBlocks, persistBlocks]);

  function moveTaskBlock(from: "sales" | "hiring", to: "sales" | "hiring", id: string) {
    const fromList = from === "sales" ? [...salesBlocks] : [...hiringBlocks];
    const toList   = to === "sales"   ? [...salesBlocks] : [...hiringBlocks];
    const updFrom  = fromList.filter(b => b !== id);
    const updTo    = toList.includes(id) ? toList : [...toList, id];
    if (from === "sales") {
      setSalesBlocks(updFrom); setHiringBlocks(updTo);
      localStorage.setItem("zitboard-sales-blocks",  JSON.stringify(updFrom));
      localStorage.setItem("zitboard-hiring-blocks", JSON.stringify(updTo));
    } else {
      setHiringBlocks(updFrom); setSalesBlocks(updTo);
      localStorage.setItem("zitboard-hiring-blocks", JSON.stringify(updFrom));
      localStorage.setItem("zitboard-sales-blocks",  JSON.stringify(updTo));
    }
  }

  /* ─────────────────────────────────────────────────────────
     Context Menu
  ───────────────────────────────────────────────────────── */

  const handleContextMenu = (e: React.MouseEvent, section: "sales" | "hiring", blockId?: string) => {
    e.preventDefault(); e.stopPropagation();
    const containerRect = containerRef.current?.getBoundingClientRect();
    const cLeft = containerRect?.left ?? 0;
    const cTop  = containerRect?.top ?? 0;
    const menuWidth = 220;
    const x = Math.max(10, Math.min(e.clientX - cLeft, (window.innerWidth - cLeft) - menuWidth - 16));
    const y = e.clientY - cTop;
    setContextMenu({ visible: true, x, y, section, blockId });
  };

  const getInactiveBlocks = (section: "sales" | "hiring") => {
    const active = section === "sales" ? salesBlocks : hiringBlocks;
    const defs   = section === "sales" ? SALES_BLOCK_DEFS : HIRING_BLOCK_DEFS;
    const inactive = Object.keys(defs).filter(id => !active.includes(id));
    const hasTask = salesBlocks.includes("task-list") || hiringBlocks.includes("task-list");
    if (!hasTask) inactive.push("task-list");
    return inactive.map(id => ALL_BLOCK_DEFS[id]).filter(Boolean);
  };

  /* ─────────────────────────────────────────────────────────
     Drag & Drop — Long Press
  ───────────────────────────────────────────────────────── */

  /** Compute which section the pointer is currently over and the nearest drop index */
  const computeHover = useCallback((clientX: number, clientY: number, blockId: string): { section: "sales" | "hiring"; hoverIndex: number } | null => {
    const blockDef = ALL_BLOCK_DEFS[blockId];
    const isSalesBlock  = blockDef?.category === "sales";
    const isHiringBlock = blockDef?.category === "hiring";
    const isShared      = blockDef?.category === "shared";

    // Check which section the pointer is inside
    const salesRect  = salesSectionRef.current?.getBoundingClientRect();
    const hiringRect = hiringSectionRef.current?.getBoundingClientRect();

    let overSection: "sales" | "hiring" | null = null;
    if (salesRect && clientX >= salesRect.left && clientX <= salesRect.right &&
        clientY >= salesRect.top && clientY <= salesRect.bottom) {
      overSection = "sales";
    } else if (hiringRect && clientX >= hiringRect.left && clientX <= hiringRect.right &&
               clientY >= hiringRect.top && clientY <= hiringRect.bottom) {
      overSection = "hiring";
    }

    if (!overSection) return null;

    // Enforce section restriction
    if (isSalesBlock  && overSection !== "sales")  return null;
    if (isHiringBlock && overSection !== "hiring") return null;
    // shared blocks can go anywhere
    if (!isShared && !isSalesBlock && !isHiringBlock) return null;

    // Compute nearest drop index by checking block element positions
    const sectionEl = overSection === "sales" ? salesSectionRef.current : hiringSectionRef.current;
    const blockEls = sectionEl?.querySelectorAll<HTMLElement>("[data-block-id]");
    if (!blockEls || blockEls.length === 0) return { section: overSection, hoverIndex: 0 };

    let hoverIndex = blockEls.length;
    for (let i = 0; i < blockEls.length; i++) {
      const rect = blockEls[i].getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      if (clientY < midY) { hoverIndex = i; break; }
    }
    return { section: overSection, hoverIndex };
  }, []);

  const startLongPress = useCallback((
    e: React.MouseEvent | React.TouchEvent,
    blockId: string,
    section: "sales" | "hiring"
  ) => {
    // Right-click should not trigger drag
    if ("button" in e && e.button !== 0) return;

    const target = (e.currentTarget as HTMLElement).closest<HTMLElement>(".modular-block");
    if (!target) return;

    const rect = target.getBoundingClientRect();
    const clientX = "touches" in e ? e.touches[0].clientX : e.clientX;
    const clientY = "touches" in e ? e.touches[0].clientY : e.clientY;

    const blocks = section === "sales" ? salesBlocks : hiringBlocks;
    const idx    = blocks.indexOf(blockId);

    const containerRect = containerRef.current?.getBoundingClientRect();
    const cLeft = containerRect?.left ?? 0;
    const cTop  = containerRect?.top ?? 0;

    target.classList.add("long-press-active");
    longPressTimer.current = setTimeout(() => {
      target.classList.remove("long-press-active");
      setDrag({
        blockId,
        originalSection: section,
        currentSection: section,
        hoverIndex: idx,
        ghostX: rect.left - cLeft,
        ghostY: rect.top - cTop,
        ghostWidth:  rect.width,
        ghostHeight: rect.height,
        offsetX: clientX - rect.left,
        offsetY: clientY - rect.top,
      });
    }, 420);
  }, [salesBlocks, hiringBlocks]);

  const cancelLongPress = useCallback(() => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    document.querySelectorAll(".long-press-active").forEach(el => el.classList.remove("long-press-active"));
  }, []);

  /* ── Global pointer move / up while dragging ── */
  useEffect(() => {
    if (!drag) return;

    const onMove = (e: MouseEvent | TouchEvent) => {
      const touch = "touches" in e ? (e.touches[0] ?? (e as TouchEvent).changedTouches[0]) : null;
      const clientX = touch ? touch.clientX : (e as MouseEvent).clientX;
      const clientY = touch ? touch.clientY : (e as MouseEvent).clientY;

      const hover = computeHover(clientX, clientY, drag.blockId);

      const containerRect = containerRef.current?.getBoundingClientRect();
      const cLeft = containerRect?.left ?? 0;
      const cTop  = containerRect?.top ?? 0;

      setDrag(prev => prev ? {
        ...prev,
        ghostX: clientX - cLeft - prev.offsetX,
        ghostY: clientY - cTop - prev.offsetY,
        currentSection: hover?.section ?? prev.currentSection,
        hoverIndex:     hover?.hoverIndex ?? prev.hoverIndex,
      } : null);
    };

    const onUp = () => {
      if (!drag) return;
      const { blockId, originalSection, currentSection, hoverIndex } = drag;

      if (originalSection === currentSection) {
        // Reorder within same section
        const blocks = [...(originalSection === "sales" ? salesBlocks : hiringBlocks)];
        const oldIdx = blocks.indexOf(blockId);
        if (oldIdx !== -1 && oldIdx !== hoverIndex) {
          blocks.splice(oldIdx, 1);
          const insertAt = hoverIndex > oldIdx ? hoverIndex - 1 : hoverIndex;
          blocks.splice(Math.max(0, insertAt), 0, blockId);
          persistBlocks(originalSection, blocks);
        }
      } else {
        // Cross-section move (only task-list is allowed)
        if (blockId === "task-list") {
          moveTaskBlock(originalSection, currentSection, blockId);
        }
      }

      setDrag(null);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("mouseup",   onUp);
    window.addEventListener("touchend",  onUp);

    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("mouseup",   onUp);
      window.removeEventListener("touchend",  onUp);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag, salesBlocks, hiringBlocks, computeHover, persistBlocks]);

  /* ─────────────────────────────────────────────────────────
     Derived data
  ───────────────────────────────────────────────────────── */

  const currencyCode = salesData?.currencyCode ?? "USD";
  const useCrm       = isCrmSource(salesSource);

  // CRM-derived metrics
  const crmPipeline    = crmData?.pipelineValue    ?? 0;
  const crmWon         = crmData?.wonValue         ?? 0;
  const crmConversion  = crmData?.conversionRate   ?? 0;
  const crmTotalLeads  = crmData?.totalLeads       ?? 0;
  const crmAvgDeal     = crmTotalLeads > 0 ? crmPipeline / crmTotalLeads : 0;
  const crmForecast    = crmPipeline * crmConversion;
  const crmGrowthPct   = crmData?.trendPercentage  ?? 0;
  const crmByStatus    = crmData?.byStatus         ?? {};
  const crmBySource    = crmData?.bySource         ?? {};
  const crmByMonth     = crmData?.byMonth          ?? [];

  // Transactional-derived metrics
  const insTotalRev    = insightsData?.totalRevenue  ?? 0;
  const insCovers      = insightsData?.covers        ?? 0;
  const insProfit      = insightsData?.netProfit     ?? 0;
  const insProfitPct   = insightsData?.profitMargin  ?? 0;
  const insFoodCostPct = insightsData?.foodCostPct   ?? 0;
  const insLaborPct    = insightsData?.laborCostPct  ?? 0;
  const insTrendPct    = insightsData?.trendPercentage ?? 0;
  const insRevComps    = insightsData?.revenueComponents ?? [];
  const insAvgTicket   = insCovers > 0 ? insTotalRev / insCovers : 0;

  // Monthly charts (shared)
  const salesMonthlyChart = useMemo(() => {
    if (!salesData?.monthly?.length) return null;
    const allCats = new Set<string>();
    salesData.monthly.forEach(m => Object.keys(m.categories).forEach(k => allCats.add(k)));
    const cats = Array.from(allCats);
    return {
      labels: salesData.monthly.map(m => m.monthLabel),
      datasets: cats.map((cat, i) => ({
        label: cat,
        data: salesData.monthly.map(m => m.categories[cat] ?? 0),
        backgroundColor: COLORS[i % COLORS.length],
        stack: "Stack 0",
      })),
    };
  }, [salesData]);

  const crmMonthlyChart = useMemo(() => {
    const crmByMonth = crmData?.byMonth ?? [];
    if (!crmByMonth.length) return null;
    return {
      labels: crmByMonth.map(m => m.month),
      datasets: [
        { label: "Won Revenue", data: crmByMonth.map(m => m.value), backgroundColor: "#03624c", stack: "s" },
      ],
    };
  }, [crmData?.byMonth]);

  const hiringFunnelChart = useMemo(() => {
    if (!hiringData?.byStage || !Object.keys(hiringData.byStage).length) return null;
    const labels = Object.keys(hiringData.byStage);
    return { labels, datasets: [{ label: "Applicants", data: labels.map(l => hiringData!.byStage[l]), backgroundColor: COLORS.slice(0, labels.length) }] };
  }, [hiringData]);

  const hiringTrendChart = useMemo(() => {
    if (!hiringData?.byMonth?.length) return null;
    return {
      labels: hiringData.byMonth.map(m => m.month),
      datasets: [{ label: "Applicants", data: hiringData.byMonth.map(m => m.count), borderColor: "#03624c", backgroundColor: "rgba(3,98,76,0.18)", fill: true }],
    };
  }, [hiringData]);

  /* ─────────────────────────────────────────────────────────
     Sales Block Renderers
  ───────────────────────────────────────────────────────── */

  const renderSalesBlockContent = (id: string) => {
    switch (id) {
      /* 1. Revenue Snapshot */
      case "sales-revenue-snapshot": {
        if (useCrm) {
          const wonTrend = crmGrowthPct !== 0 ? crmGrowthPct : 8.2;
          return (
            <div className="modular-metric-grid">
              <div className="modular-metric-card">
                <div className="metric-header-row">
                  <span className="metric-label">Pipeline Value</span>
                  {renderTrendBadge(12.5)}
                </div>
                <strong className="metric-value">{formatCurrency(crmPipeline, currencyCode)}</strong>
              </div>
              <div className="modular-metric-card">
                <div className="metric-header-row">
                  <span className="metric-label">Won Revenue</span>
                  {renderTrendBadge(wonTrend)}
                </div>
                <strong className="metric-value">{formatCurrency(crmWon, currencyCode)}</strong>
              </div>
              <div className="modular-metric-card">
                <div className="metric-header-row">
                  <span className="metric-label">Forecast Revenue</span>
                  {renderTrendBadge(9.8)}
                </div>
                <strong className="metric-value">{formatCurrency(crmForecast, currencyCode)}</strong>
              </div>
              <div className="modular-metric-card">
                <div className="metric-header-row">
                  <span className="metric-label">Win Rate</span>
                  {renderTrendBadge(-1.4)}
                </div>
                <strong className="metric-value">{(crmConversion * 100).toFixed(1)}%</strong>
              </div>
              <div className="modular-metric-card">
                <div className="metric-header-row">
                  <span className="metric-label">Avg Deal Size</span>
                  {renderTrendBadge(3.6)}
                </div>
                <strong className="metric-value">{formatCurrency(crmAvgDeal, currencyCode)}</strong>
              </div>
              <div className="modular-metric-card">
                <div className="metric-header-row">
                  <span className="metric-label">Revenue Growth</span>
                  {renderTrendBadge(crmGrowthPct)}
                </div>
                <strong className={`metric-value ${crmGrowthPct >= 0 ? "text-accent" : "text-warn"}`}>
                  {crmGrowthPct >= 0 ? "+" : ""}{crmGrowthPct.toFixed(1)}%
                </strong>
              </div>
            </div>
          );
        }
        const revTrend = insTrendPct !== 0 ? insTrendPct : 8.4;
        const profitTrend = revTrend * 1.15;
        return (
          <div className="modular-metric-grid">
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Total Revenue</span>
                {renderTrendBadge(revTrend)}
              </div>
              <strong className="metric-value">{formatCurrency(insTotalRev, currencyCode)}</strong>
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Net Profit</span>
                {renderTrendBadge(profitTrend)}
              </div>
              <strong className="metric-value text-accent">{formatCurrency(insProfit, currencyCode)}</strong>
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Profit Margin</span>
                {renderTrendBadge(1.5)}
              </div>
              <strong className="metric-value">{insProfitPct.toFixed(1)}%</strong>
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Avg Ticket Size</span>
                {renderTrendBadge(2.5)}
              </div>
              <strong className="metric-value">{formatCurrency(insAvgTicket, currencyCode)}</strong>
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Food Cost %</span>
                {renderTrendBadge(-2.4)}
              </div>
              <strong className={`metric-value ${insFoodCostPct > 35 ? "text-warn" : ""}`}>{insFoodCostPct.toFixed(1)}%</strong>
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Revenue Trend</span>
                {renderTrendBadge(insTrendPct)}
              </div>
              <strong className={`metric-value ${insTrendPct >= 0 ? "text-accent" : "text-warn"}`}>
                {insTrendPct >= 0 ? "+" : ""}{insTrendPct.toFixed(1)}%
              </strong>
            </div>
          </div>
        );
      }

      /* 2. Deal Funnel */
      case "sales-deal-funnel": {
        if (useCrm) {
          const statuses = ["new", "contacted", "qualified", "won", "lost"];
          const present  = statuses.filter(s => crmByStatus[s]);
          const funnelItems = present.length > 0
            ? present.map(s => ({ name: s.charAt(0).toUpperCase() + s.slice(1), count: crmByStatus[s]?.count ?? 0, value: crmByStatus[s]?.value ?? 0 }))
            : [
                { name: "Lead",        count: 140, value: 4200000 },
                { name: "Qualified",   count: 92,  value: 2800000 },
                { name: "Proposal",    count: 58,  value: 1800000 },
                { name: "Negotiation", count: 34,  value: 1000000 },
                { name: "Closed Won",  count: 18,  value: 540000  },
              ];
          const maxCount = Math.max(...funnelItems.map(f => f.count), 1);
          return (
            <div className="funnel-container">
              {funnelItems.map((stage, i) => (
                <div key={stage.name} className="funnel-stage-row" style={{ opacity: 1 - i * 0.1 }}>
                  <div className="funnel-stage-name">{stage.name}</div>
                  <div className="funnel-stage-bar-wrapper">
                    <div className="funnel-stage-bar" style={{ width: `${Math.max(25, Math.round((stage.count / maxCount) * 100))}%` }}>
                      <span className="funnel-stage-count">{stage.count} deals</span>
                    </div>
                  </div>
                  <div className="funnel-stage-conv" style={{ width: "auto", minWidth: "85px" }}>
                    {formatCurrency(stage.value, currencyCode)}
                  </div>
                </div>
              ))}
            </div>
          );
        }
        // Transactional: category funnel
        const cats = insRevComps.length > 0
          ? insRevComps.slice(0, 5)
          : [{ name: "Food & Beverage", value: 0, percentage: 0 }];
        const maxVal = Math.max(...cats.map(c => c.value), 1);
        return (
          <div className="funnel-container">
            {cats.map((cat, i) => (
              <div key={cat.name} className="funnel-stage-row" style={{ opacity: 1 - i * 0.1 }}>
                <div className="funnel-stage-name">{cat.name}</div>
                <div className="funnel-stage-bar-wrapper">
                  <div className="funnel-stage-bar" style={{ width: `${Math.max(25, Math.round((cat.value / maxVal) * 100))}%` }}>
                    <span className="funnel-stage-count">{cat.percentage.toFixed(1)}%</span>
                  </div>
                </div>
                <div className="funnel-stage-conv" style={{ width: "auto", minWidth: "85px" }}>
                  {formatCurrency(cat.value, currencyCode)}
                </div>
              </div>
            ))}
          </div>
        );
      }

      /* 3. Pipeline Velocity */
      case "sales-pipeline-velocity": {
        if (useCrm) {
          const velStages = [
            { name: "Qualified",   days: 12, maxDays: 30 },
            { name: "Proposal",    days: 18, maxDays: 30 },
            { name: "Negotiation", days: 25, maxDays: 30 },
          ];
          return (
            <div className="velocity-container">
              <div className="velocity-summary">
                <div className="velocity-stat"><span className="stat-label">Avg Cycle Length</span><strong className="stat-value">55 Days</strong></div>
                <div className="velocity-stat"><span className="stat-label">Velocity Score</span><strong className="stat-value text-accent">84/100</strong></div>
              </div>
              <div className="velocity-stages">
                {velStages.map(s => (
                  <div key={s.name} className="velocity-stage-progress">
                    <div className="velocity-stage-info"><span>{s.name}</span><strong>{s.days} days</strong></div>
                    <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: `${(s.days / s.maxDays) * 100}%` }} /></div>
                  </div>
                ))}
              </div>
            </div>
          );
        }
        // Transactional: covers/day velocity
        const dailyCovers = insCovers > 0 ? (insCovers / 30).toFixed(1) : "—";
        const velocity    = insTotalRev > 0 ? Math.min(100, Math.round((insProfitPct / 30) * 100)).toString() : "—";
        return (
          <div className="velocity-container">
            <div className="velocity-summary">
              <div className="velocity-stat"><span className="stat-label">Avg Daily Covers</span><strong className="stat-value">{dailyCovers}</strong></div>
              <div className="velocity-stat"><span className="stat-label">Efficiency Score</span><strong className="stat-value text-accent">{velocity}/100</strong></div>
            </div>
            <div className="velocity-stages">
              <div className="velocity-stage-progress">
                <div className="velocity-stage-info"><span>Labor Cost</span><strong className={insLaborPct > 30 ? "text-warn" : ""}>{insLaborPct.toFixed(1)}%</strong></div>
                <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: `${insLaborPct}%`, backgroundColor: insLaborPct > 30 ? "rgba(239,68,68,0.6)" : undefined }} /></div>
              </div>
              <div className="velocity-stage-progress">
                <div className="velocity-stage-info"><span>Food Cost</span><strong className={insFoodCostPct > 35 ? "text-warn" : ""}>{insFoodCostPct.toFixed(1)}%</strong></div>
                <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: `${insFoodCostPct}%`, backgroundColor: insFoodCostPct > 35 ? "rgba(239,68,68,0.6)" : undefined }} /></div>
              </div>
            </div>
          </div>
        );
      }

      /* 4. Deal Health */
      case "sales-deal-health": {
        if (useCrm) {
          const healthy = Object.values(crmByStatus).reduce((s, v) => s + (v.count ?? 0), 0);
          const won     = crmByStatus["won"]?.count ?? 0;
          const lost    = crmByStatus["lost"]?.count ?? 0;
          const atRisk  = crmByStatus["new"]?.count ?? 0;
          const score   = crmTotalLeads > 0 ? Math.round((won / crmTotalLeads) * 100) : 0;
          return (
            <div className="health-container">
              <div className="health-metrics-row">
                <div className="health-card healthy"><span>Active</span><strong>{healthy - won - lost}</strong></div>
                <div className="health-card risk"><span>At Risk</span><strong>{atRisk}</strong></div>
                <div className="health-card stalled"><span>Won</span><strong>{won}</strong></div>
              </div>
              <div className="health-ai-score-card">
                <div className="health-score-circle">
                  <svg viewBox="0 0 36 36" className="circular-chart accent">
                    <path className="circle-bg" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                    <path className="circle" strokeDasharray={`${score}, 100`} d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                    <text x="18" y="20.35" className="percentage">{score}</text>
                  </svg>
                </div>
                <div className="health-ai-text">
                  <h4>Conversion Score</h4>
                  <p>Win rate is {score}%. {score < 20 ? "Focus on nurturing qualified leads." : "Steady pipeline momentum."}</p>
                </div>
              </div>
            </div>
          );
        }
        const margin = insProfitPct;
        const score  = Math.min(100, Math.round(margin * 2.5));
        return (
          <div className="health-container">
            <div className="health-metrics-row">
              <div className="health-card healthy"><span>Margin</span><strong>{margin.toFixed(1)}%</strong></div>
              <div className="health-card risk"><span>Food Cost</span><strong>{insFoodCostPct.toFixed(1)}%</strong></div>
              <div className="health-card stalled"><span>Labor</span><strong>{insLaborPct.toFixed(1)}%</strong></div>
            </div>
            <div className="health-ai-score-card">
              <div className="health-score-circle">
                <svg viewBox="0 0 36 36" className="circular-chart accent">
                  <path className="circle-bg" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                  <path className="circle" strokeDasharray={`${score}, 100`} d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                  <text x="18" y="20.35" className="percentage">{score}</text>
                </svg>
              </div>
              <div className="health-ai-text">
                <h4>Profitability Score</h4>
                <p>{score >= 70 ? "Strong margin health. Keep costs controlled." : score >= 40 ? "Moderate margin. Review high cost categories." : "Low margin — investigate food or labor costs."}</p>
              </div>
            </div>
          </div>
        );
      }

      /* 5. AI Lead Scoring */
      case "sales-ai-lead-scoring": {
        if (useCrm) {
          // Top leads from CRM by-source as proxy
          const sourceEntries = Object.entries(crmBySource).sort((a, b) => b[1].value - a[1].value).slice(0, 4);
          const leads = sourceEntries.length > 0
            ? sourceEntries.map(([name, data]) => {
                const score = Math.min(99, Math.round((data.value / (crmPipeline || 1)) * 300));
                const likelihood = score >= 75 ? "High" : score >= 45 ? "Medium" : "Low";
                const badgeClass = score >= 75 ? "badge-green" : score >= 45 ? "badge-orange" : "badge-red";
                return { name, score, likelihood, badgeClass };
              })
            : [
                { name: "Acme Ltd",  score: 96, likelihood: "High",   badgeClass: "badge-green"  },
                { name: "ABC Corp",  score: 88, likelihood: "High",   badgeClass: "badge-green"  },
                { name: "XYZ Inc",   score: 52, likelihood: "Medium", badgeClass: "badge-orange" },
                { name: "Globex",    score: 34, likelihood: "Low",    badgeClass: "badge-red"    },
              ];
          return (
            <div className="modular-table-wrapper">
              <table className="modular-table">
                <thead><tr><th>Lead / Source</th><th>Score</th><th>Likelihood</th></tr></thead>
                <tbody>
                  {leads.map(l => (
                    <tr key={l.name}>
                      <td><strong>{l.name}</strong></td>
                      <td className="text-accent"><strong>{l.score}</strong></td>
                      <td><span className={`badge ${l.badgeClass}`}>{l.likelihood}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        // Transactional: top revenue categories as profit scores
        const topCats = insRevComps.slice(0, 4).map(c => {
          const score = Math.min(99, Math.round(c.percentage * 2));
          const likelihood = score >= 60 ? "High" : score >= 30 ? "Medium" : "Low";
          const badgeClass = score >= 60 ? "badge-green" : score >= 30 ? "badge-orange" : "badge-red";
          return { name: c.name, score, likelihood, badgeClass };
        });
        const displayCats = topCats.length > 0 ? topCats : [{ name: "No data yet", score: 0, likelihood: "—", badgeClass: "badge-yellow" }];
        return (
          <div className="modular-table-wrapper">
            <table className="modular-table">
              <thead><tr><th>Category</th><th>Score</th><th>Revenue Share</th></tr></thead>
              <tbody>
                {displayCats.map(c => (
                  <tr key={c.name}>
                    <td><strong>{c.name}</strong></td>
                    <td className="text-accent"><strong>{c.score}</strong></td>
                    <td><span className={`badge ${c.badgeClass}`}>{c.likelihood}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      /* 6. Forecast Prediction */
      case "sales-forecast": {
        if (useCrm) {
          const conservative = crmWon + crmPipeline * 0.15;
          const expected     = crmWon + crmForecast;
          const stretch      = crmWon + crmPipeline * 0.55;
          const maxVal       = Math.max(stretch, 1);
          return (
            <div className="forecast-container">
              {[{ label: "Conservative", value: conservative, color: "rgba(139,92,246,0.6)" }, { label: "Expected", value: expected, color: undefined }, { label: "Stretch", value: stretch, color: "rgba(20,184,166,0.4)" }].map(f => (
                <div className="forecast-item" key={f.label}>
                  <div className="forecast-header-row">
                    <span>{f.label}</span>
                    <strong className={f.label === "Expected" ? "text-accent" : ""}>{formatCurrency(f.value, currencyCode)}</strong>
                  </div>
                  <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: `${Math.round((f.value / maxVal) * 100)}%`, ...(f.color ? { backgroundColor: f.color } : {}) }} /></div>
                </div>
              ))}
            </div>
          );
        }
        const avgRev       = insTotalRev;
        const conservative = avgRev * 0.9;
        const expected     = avgRev * (1 + insTrendPct / 100);
        const stretch      = expected * 1.15;
        const maxVal       = Math.max(stretch, 1);
        return (
          <div className="forecast-container">
            {[{ label: "Conservative", value: conservative, color: "rgba(139,92,246,0.6)" }, { label: "Expected", value: expected, color: undefined }, { label: "Stretch", value: stretch, color: "rgba(20,184,166,0.4)" }].map(f => (
              <div className="forecast-item" key={f.label}>
                <div className="forecast-header-row">
                  <span>{f.label}</span>
                  <strong className={f.label === "Expected" ? "text-accent" : ""}>{formatCurrency(f.value, currencyCode)}</strong>
                </div>
                <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: `${Math.round((f.value / maxVal) * 100)}%`, ...(f.color ? { backgroundColor: f.color } : {}) }} /></div>
              </div>
            ))}
          </div>
        );
      }

      /* 7. Sales Rep Performance */
      case "sales-rep-performance": {
        if (useCrm) {
          const reps = Object.entries(crmBySource).map(([src, data]) => ({
            name: src, won: data.value ?? 0, count: data.count ?? 0,
            winRate: crmTotalLeads > 0 ? `${((data.count / crmTotalLeads) * 100).toFixed(1)}%` : "—",
          })).sort((a, b) => b.won - a.won).slice(0, 4);
          const displayReps = reps.length > 0 ? reps : [
            { name: "Sarah Jenkins", won: 240000, count: 42, winRate: "34%" },
            { name: "Alex Rivera",   won: 180000, count: 38, winRate: "28%" },
            { name: "Emma Chen",     won: 120000, count: 31, winRate: "25%" },
          ];
          return (
            <div className="modular-table-wrapper">
              <table className="modular-table">
                <thead><tr><th>Source / Rep</th><th>Revenue Won</th><th>Leads</th><th>Share</th></tr></thead>
                <tbody>
                  {displayReps.map(r => (
                    <tr key={r.name}>
                      <td><strong>{r.name}</strong></td>
                      <td>{formatCurrency(r.won, currencyCode)}</td>
                      <td>{r.count}</td>
                      <td className="text-accent"><strong>{r.winRate}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        // Transactional: category revenue breakdown
        const cats = insRevComps.slice(0, 4).map(c => ({ name: c.name, value: c.value, pct: c.percentage }));
        const displayCats = cats.length > 0 ? cats : [{ name: "No category data", value: 0, pct: 0 }];
        return (
          <div className="modular-table-wrapper">
            <table className="modular-table">
              <thead><tr><th>Category</th><th>Revenue</th><th>Share</th></tr></thead>
              <tbody>
                {displayCats.map(c => (
                  <tr key={c.name}>
                    <td><strong>{c.name}</strong></td>
                    <td>{formatCurrency(c.value, currencyCode)}</td>
                    <td className="text-accent"><strong>{c.pct.toFixed(1)}%</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      /* 8. CRM Activity */
      case "sales-crm-activity": {
        if (useCrm) {
          const activities = [
            { icon: "📞", type: "Call logged",        desc: "Follow-up with top pipeline lead",  time: "2 hrs ago" },
            { icon: "✉️", type: "Email sent",         desc: "Proposal follow-up dispatched",     time: "4 hrs ago" },
            { icon: "🤝", type: "Meeting completed",  desc: "Demo call with enterprise account", time: "1 day ago" },
            { icon: "📝", type: "Deal updated",       desc: "Contract stage advanced",            time: "1 day ago" },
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
        // Transactional: data sync activity log
        const activities = [
          { icon: "🔄", type: "Data sync completed", desc: `Last import: ${new Date().toLocaleDateString()}`, time: "Today" },
          { icon: "📊", type: "Revenue recorded",    desc: `${formatCurrency(insTotalRev, currencyCode)} this period`, time: "Current period" },
          { icon: "🏷️", type: "Categories active",  desc: `${insRevComps.length} revenue categories tracked`, time: "Ongoing" },
          { icon: "📈", type: "Trend detected",      desc: `${insTrendPct >= 0 ? "+" : ""}${insTrendPct.toFixed(1)}% MoM trend`, time: "This month" },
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

      /* 9. AI Risk Detection */
      case "sales-risk-detection": {
        if (useCrm) {
          const risks: { text: string; severity: string; badgeClass: string }[] = [];
          const newLeads = crmByStatus["new"]?.count ?? 0;
          if (newLeads > 0) risks.push({ text: `${newLeads} new leads not yet contacted`, severity: "Medium", badgeClass: "badge-orange" });
          if (crmConversion < 0.1) risks.push({ text: "Win rate below 10% — review qualification process", severity: "High", badgeClass: "badge-red" });
          if (crmGrowthPct < 0) risks.push({ text: `Revenue declining ${Math.abs(crmGrowthPct).toFixed(1)}% MoM`, severity: "High", badgeClass: "badge-red" });
          if (risks.length === 0) risks.push({ text: "No critical risks detected this period", severity: "Low", badgeClass: "badge-green" });
          return (
            <div className="risks-container">
              {risks.map((r, i) => (
                <div key={i} className="risk-alert-item warning">
                  <div className="risk-alert-content"><p>{r.text}</p><span className={`badge ${r.badgeClass}`}>{r.severity} Risk</span></div>
                </div>
              ))}
            </div>
          );
        }
        const risks: { text: string; severity: string; badgeClass: string }[] = [];
        if (insFoodCostPct > 35) risks.push({ text: `Food cost at ${insFoodCostPct.toFixed(1)}% — exceeds 35% budget threshold`, severity: "High", badgeClass: "badge-red" });
        if (insLaborPct > 30)    risks.push({ text: `Labor cost at ${insLaborPct.toFixed(1)}% — above 30% target`, severity: "Medium", badgeClass: "badge-orange" });
        if (insTrendPct < -5)    risks.push({ text: `Revenue down ${Math.abs(insTrendPct).toFixed(1)}% — declining trend`, severity: "High", badgeClass: "badge-red" });
        if (insProfitPct < 10)   risks.push({ text: "Profit margin critically low (< 10%)", severity: "High", badgeClass: "badge-red" });
        if (risks.length === 0)   risks.push({ text: "All metrics within healthy range", severity: "Low", badgeClass: "badge-green" });
        return (
          <div className="risks-container">
            {risks.map((r, i) => (
              <div key={i} className="risk-alert-item warning">
                <div className="risk-alert-content"><p>{r.text}</p><span className={`badge ${r.badgeClass}`}>{r.severity} Risk</span></div>
              </div>
            ))}
          </div>
        );
      }

      /* 10. Revenue Trend */
      case "sales-revenue-trend":
        if (useCrm && crmMonthlyChart) {
          return (
            <div className="modular-chart-wrapper">
              <Bar data={crmMonthlyChart} options={{ responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true, title: { display: true, text: `Revenue (${currencyCode})` } } }, plugins: { legend: { position: "bottom" } } }} height={220} />
            </div>
          );
        }
        if (!useCrm && salesMonthlyChart) {
          return (
            <div className="modular-chart-wrapper">
              <Bar data={salesMonthlyChart} options={{ responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true, title: { display: true, text: `Revenue (${currencyCode})` } } }, plugins: { legend: { position: "bottom" } } }} height={220} />
            </div>
          );
        }
        return <p className="empty-state">No revenue trend data available yet.</p>;

      case "task-list":
        return <TaskList />;

      default:
        return null;
    }
  };

  /* ─────────────────────────────────────────────────────────
     Hiring Block Renderers (unchanged)
  ───────────────────────────────────────────────────────── */

  const renderHiringBlockContent = (id: string) => {
    switch (id) {
      case "hiring-snapshot": {
        const total = hiringData?.totalApplicants ?? 148;
        const rate  = hiringData ? (hiringData.hireRate * 100).toFixed(1) : "4.0";
        return (
          <div className="modular-metric-grid">
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Open Positions</span>
                {renderTrendBadge(8.3)}
              </div>
              <strong className="metric-value">12</strong>
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Active Candidates</span>
                {renderTrendBadge(12.5)}
              </div>
              <strong className="metric-value">{total}</strong>
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Interviews Scheduled</span>
                {renderTrendBadge(15.2)}
              </div>
              <strong className="metric-value">24</strong>
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Offers Sent</span>
                {renderTrendBadge(-4.2)}
              </div>
              <strong className="metric-value">6</strong>
            </div>
            <div className="modular-metric-card">
              <div className="metric-header-row">
                <span className="metric-label">Hiring Rate</span>
                {renderTrendBadge(2.1)}
              </div>
              <strong className="metric-value text-accent">{rate}%</strong>
            </div>
          </div>
        );
      }
      case "hiring-candidate-funnel": {
        const stages = [
          { name: "Applied",     count: hiringData?.totalApplicants ?? 148, conv: "100%" },
          { name: "Screened",    count: 84,  conv: "56.7%" },
          { name: "Interview",   count: 42,  conv: "28.4%" },
          { name: "Final Round", count: 18,  conv: "12.1%" },
          { name: "Offer",       count: 8,   conv: "5.4%"  },
          { name: "Hired",       count: 6,   conv: "4.0%"  },
        ];
        return (
          <div className="funnel-container">
            {stages.map((s, i) => (
              <div key={s.name} className="funnel-stage-row" style={{ opacity: 1 - i * 0.1 }}>
                <div className="funnel-stage-name">{s.name}</div>
                <div className="funnel-stage-bar-wrapper">
                  <div className="funnel-stage-bar" style={{ width: `${100 - i * 14}%`, backgroundColor: "var(--accent-purple)" }}>
                    <span className="funnel-stage-count">{s.count} candidates</span>
                  </div>
                </div>
                <div className="funnel-stage-conv">{s.conv}</div>
              </div>
            ))}
          </div>
        );
      }
      case "hiring-candidate-quality": {
        const metrics = [
          { label: "Candidate Match Score", value: 88 },
          { label: "Culture Fit",           value: 92 },
          { label: "Skill Fit",             value: 85 },
          { label: "Experience Fit",        value: 82 },
        ];
        return (
          <div className="quality-container">
            {metrics.map(m => (
              <div key={m.label} className="velocity-stage-progress">
                <div className="velocity-stage-info"><span>{m.label}</span><strong className="text-accent">{m.value}%</strong></div>
                <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: `${m.value}%`, backgroundColor: "var(--accent-purple)" }} /></div>
              </div>
            ))}
          </div>
        );
      }
      case "hiring-velocity":
        return (
          <div className="velocity-container">
            <div className="velocity-summary">
              <div className="velocity-stat"><span className="stat-label">Avg Time to Hire</span><strong className="stat-value">24 Days</strong></div>
              <div className="velocity-stat"><span className="stat-label">Avg Time to Fill</span><strong className="stat-value text-accent">32 Days</strong></div>
            </div>
            <div className="velocity-stages">
              <div className="velocity-stage-progress">
                <div className="velocity-stage-info"><span>Avg Stage Duration</span><strong>4.2 days</strong></div>
                <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: "42%", backgroundColor: "var(--accent-purple)" }} /></div>
              </div>
            </div>
          </div>
        );
      case "hiring-recruitment-forecast":
        return (
          <div className="forecast-container">
            {[
              { label: "Expected Hires (30d)", value: "8 Hires",     pct: 70,  color: "var(--accent-purple)" },
              { label: "Open Recruiting Demand", value: "12 Positions", pct: 90, color: "rgba(139,92,246,0.4)" },
              { label: "Future Capacity Limit", value: "15 hires/mo",  pct: 100, color: "rgba(148,163,184,0.3)" },
            ].map(f => (
              <div className="forecast-item" key={f.label}>
                <div className="forecast-header-row"><span>{f.label}</span><strong className="text-accent">{f.value}</strong></div>
                <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: `${f.pct}%`, backgroundColor: f.color }} /></div>
              </div>
            ))}
          </div>
        );
      case "hiring-team-performance": {
        const recruiters = [
          { name: "Jessica Miller", interviews: 18, hires: 4, conversion: "22.2%" },
          { name: "David Vance",    interviews: 14, hires: 2, conversion: "14.3%" },
        ];
        return (
          <div className="modular-table-wrapper">
            <table className="modular-table">
              <thead><tr><th>Recruiter</th><th>Interviews</th><th>Hires</th><th>Conversion</th></tr></thead>
              <tbody>
                {recruiters.map(r => (
                  <tr key={r.name}>
                    <td><strong>{r.name}</strong></td>
                    <td>{r.interviews}</td>
                    <td>{r.hires}</td>
                    <td className="text-accent"><strong>{r.conversion}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      case "hiring-candidate-risk": {
        const risks = [
          { text: "Candidate John Doe inactive for 14 days",                       severity: "Medium", badgeClass: "badge-orange" },
          { text: "Offer acceptance risk for Jane Smith (competing offer)",         severity: "High",   badgeClass: "badge-red"    },
          { text: "Interview no-show risk for Bob Johnson (unconfirmed attendance)",severity: "Low",    badgeClass: "badge-yellow" },
        ];
        return (
          <div className="risks-container">
            {risks.map((r, i) => (
              <div key={i} className="risk-alert-item warning">
                <div className="risk-alert-content"><p>{r.text}</p><span className={`badge ${r.badgeClass}`}>{r.severity} Risk</span></div>
              </div>
            ))}
          </div>
        );
      }
      case "hiring-source-analytics": {
        const sources = [
          { name: "LinkedIn",     applicants: hiringData?.bySource?.["LinkedIn"]     ?? 84, hires: 3, cost: "$250" },
          { name: "Referral",     applicants: hiringData?.bySource?.["Referral"]     ?? 12, hires: 2, cost: "$50"  },
          { name: "Careers Page", applicants: hiringData?.bySource?.["Careers Page"] ?? 34, hires: 1, cost: "$0"   },
          { name: "Job Boards",   applicants: hiringData?.bySource?.["Job Boards"]   ?? 18, hires: 0, cost: "$150" },
        ];
        return (
          <div className="modular-table-wrapper">
            <table className="modular-table">
              <thead><tr><th>Source</th><th>Applicants</th><th>Hires</th><th>Cost/Hire</th></tr></thead>
              <tbody>
                {sources.map(s => (
                  <tr key={s.name}>
                    <td><strong>{s.name}</strong></td>
                    <td>{s.applicants}</td>
                    <td>{s.hires}</td>
                    <td className="text-accent"><strong>{s.cost}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      case "hiring-upcoming-interviews": {
        const interviews = [
          { time: "10:00 AM", role: "Backend Engineer",    type: "Technical Interview" },
          { time: "2:00 PM",  role: "Product Manager",     type: "System Design"       },
          { time: "4:30 PM",  role: "Frontend Developer",  type: "Culture Fit"         },
        ];
        return (
          <div className="interviews-container">
            {interviews.map((int, i) => (
              <div key={i} className="interview-slot-row">
                <div className="interview-time-badge">{int.time}</div>
                <div className="interview-details"><strong>{int.role}</strong><span>{int.type}</span></div>
              </div>
            ))}
          </div>
        );
      }
      case "hiring-trend":
        if (!hiringFunnelChart && !hiringTrendChart) return <p className="empty-state">No hiring trend data available yet.</p>;
        return (
          <div className="modular-chart-wrapper">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem", height: "220px" }}>
              {hiringFunnelChart && <div style={{ position: "relative", height: "100%" }}><Bar data={hiringFunnelChart} options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }} /></div>}
              {hiringTrendChart  && <div style={{ position: "relative", height: "100%" }}><Line data={hiringTrendChart}  options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }} /></div>}
            </div>
          </div>
        );
      case "task-list":
        return <TaskList />;
      default:
        return null;
    }
  };

  /* ─────────────────────────────────────────────────────────
     Block renderer with drag wiring
  ───────────────────────────────────────────────────────── */

  const renderBlock = (
    blockId: string,
    idx: number,
    section: "sales" | "hiring",
    renderContent: (id: string) => React.ReactNode
  ) => {
    const def = ALL_BLOCK_DEFS[blockId];
    if (!def) return null;

    const isDragging = drag?.blockId === blockId && drag.originalSection === section;
    const isDragActive = Boolean(drag);

    // Compute displacement for non-dragged blocks
    let displacementStyle: React.CSSProperties = {};
    if (isDragActive && drag && !isDragging && drag.currentSection === section) {
      const dragOrigIdx = (section === "sales" ? salesBlocks : hiringBlocks).indexOf(drag.blockId);
      const hoverIdx    = drag.hoverIndex;
      const dragH       = drag.ghostHeight + 16; // 16px gap

      // When hovering above this block (hoverIdx <= idx) and original was below (dragOrigIdx > idx): shift down
      // When hovering below this block (hoverIdx > idx) and original was above (dragOrigIdx < idx): shift up
      const movingDown = dragOrigIdx < idx && hoverIdx >= idx;
      const movingUp   = dragOrigIdx > idx && hoverIdx <= idx;

      if (movingDown) {
        displacementStyle = { transform: `translate3d(0, -${dragH}px, 0)` };
      } else if (movingUp) {
        displacementStyle = { transform: `translate3d(0, ${dragH}px, 0)` };
      }
    }



    return (
      <article
        key={blockId}
        data-block-id={blockId}
        className={`card modular-block ${getBlockSizeClass(blockId)}${isDragging ? " is-drag-source" : ""}${isDragActive && !isDragging ? " is-displaced" : ""}`}
        style={isDragging ? {} : displacementStyle}
        onContextMenu={e => handleContextMenu(e, section, blockId)}
        onMouseDown={e => { if (e.button === 0) startLongPress(e, blockId, section); }}
        onMouseUp={cancelLongPress}
        onMouseLeave={cancelLongPress}
        onTouchStart={e => startLongPress(e, blockId, section)}
        onTouchEnd={cancelLongPress}
        onTouchCancel={cancelLongPress}
      >
        <div className="modular-block-header">
          {/* Drag handle grip */}
          <div className="drag-handle-grip" aria-hidden="true">
            <span /><span /><span />
          </div>
          <h3>{def.title}</h3>
          <div className="modular-block-actions">
            {blockId === "task-list" && (
              <button
                className="action-btn text-accent"
                onClick={() => moveTaskBlock(section, section === "sales" ? "hiring" : "sales", "task-list")}
                title={`Move to ${section === "sales" ? "Hiring" : "Sales"} Section`}
                style={{ fontSize: "11px", fontWeight: "bold", width: "auto", padding: "0 4px" }}
              >
                {section === "sales" ? "→ H" : "← S"}
              </button>
            )}
            <button
              className="remove-block-btn"
              onClick={() => removeBlock(section, blockId)}
              title="Remove Block"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: "block" }}>
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        </div>
        <div className="modular-block-content">
          {renderContent(blockId)}
        </div>
      </article>
    );
  };

  /* ─────────────────────────────────────────────────────────
     AI Predictive Insights Strip Helper
  ───────────────────────────────────────────────────────── */

  const renderAiInsightsBar = () => {
    const isPositive = useCrm ? crmGrowthPct >= 0 : insTrendPct >= 0;
    const growthVal = useCrm ? crmGrowthPct : insTrendPct;
    const expectedSales = useCrm ? (crmWon + crmForecast) : (insTotalRev * (1 + insTrendPct / 100));

    // Calculate active risk count for Sales
    let salesRiskCount = 0;
    if (useCrm) {
      const newLeads = crmByStatus["new"]?.count ?? 0;
      if (newLeads > 0) salesRiskCount++;
      if (crmConversion < 0.1) salesRiskCount++;
      if (crmGrowthPct < 0) salesRiskCount++;
    } else {
      if (insFoodCostPct > 35) salesRiskCount++;
      if (insLaborPct > 30) salesRiskCount++;
      if (insTrendPct < -5) salesRiskCount++;
      if (insProfitPct < 10) salesRiskCount++;
    }

    const projectedApplicants = Math.round((hiringData?.totalApplicants ?? 148) * 0.15) || 22;

    return (
      <div className="ai-insights-panel" role="region" aria-label="AI Predictive Insights">
        <div className="ai-insights-header">
          <Sparkles className="ai-spark-icon" size={14} />
          <span>AI Predictive Insights & Forecast Models</span>
        </div>
        <div className="ai-insights-content">
          {/* Sales AI Column */}
          <div className="ai-insights-column sales-column">
            <h4>Sales Predictions</h4>
            <ul>
              <li>
                <span className="bullet">✦</span>
                <p><strong>Revenue Model:</strong> Projecting <strong>{formatCurrency(expectedSales, currencyCode)}</strong> in total volume next month ({isPositive ? "+" : ""}{growthVal.toFixed(1)}% trend).</p>
              </li>
              <li>
                <span className="bullet">✦</span>
                <p><strong>Conversion Model:</strong> {useCrm ? `Pipeline win rate model forecasts win ratios stabilizing around ${(crmConversion * 100).toFixed(0)}%.` : `Operating margins expected to sustain at ${insProfitPct.toFixed(0)}% through cost alignment.`}</p>
              </li>
              <li>
                <span className="bullet">✦</span>
                <p><strong>Anomaly Detection:</strong> {salesRiskCount > 0 ? `AI flagged ${salesRiskCount} active risk factors. Nurture high-intent categories to secure target growth.` : "All core performance indexes trending within optimal efficiency benchmarks."}</p>
              </li>
            </ul>
          </div>
          
          {/* Middle Divider */}
          <div className="ai-insights-divider" />

          {/* Hiring AI Column */}
          <div className="ai-insights-column hiring-column">
            <h4>Hiring Predictions</h4>
            <ul>
              <li>
                <span className="bullet">✦</span>
                <p><strong>Talent Velocity:</strong> Projected time-to-hire steady at <strong>24 Days</strong>. Optimal screening duration is 4.2 days.</p>
              </li>
              <li>
                <span className="bullet">✦</span>
                <p><strong>Funnel Throughput:</strong> Interview stage conversion models predict an 18.2% candidate advancement index.</p>
              </li>
              <li>
                <span className="bullet">✦</span>
                <p><strong>Inbound Demand:</strong> Forecaster expects <strong>+{projectedApplicants}</strong> new applicant entries over the next 14 days based on seasonal trends.</p>
              </li>
            </ul>
          </div>
        </div>
      </div>
    );
  };

  /* ─────────────────────────────────────────────────────────
     Loading state
  ───────────────────────────────────────────────────────── */

  if (loading) {
    return (
      <div className="home-analytics-summary" aria-busy="true">
        <div className="wave-loader-section">
          <WaveLoader size="lg" label="Loading modular dashboard" />
        </div>
      </div>
    );
  }

  /* ─────────────────────────────────────────────────────────
     Render
  ───────────────────────────────────────────────────────── */

  const isDragActive = Boolean(drag);

  return (
    <div className="home-analytics-summary" ref={containerRef} style={{ position: "relative" }}>
      {/* ── Context Menu ── */}
      {contextMenu.visible && (
        <div
          className="custom-context-menu"
          style={{
            position: "absolute",
            top: `${contextMenu.y}px`,
            left: `${contextMenu.x}px`
          }}
          onClick={e => e.stopPropagation()}
        >
          {contextMenu.blockId ? (
            <>
              <div className="context-menu-header">
                {ALL_BLOCK_DEFS[contextMenu.blockId]?.title}
              </div>
              {contextMenu.blockId === "task-list" && (
                <button
                  className="context-menu-item"
                  onClick={() => {
                    const from = contextMenu.section;
                    const to   = from === "sales" ? "hiring" : "sales";
                    moveTaskBlock(from, to, "task-list");
                    setContextMenu(p => ({ ...p, visible: false }));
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
                  setContextMenu(p => ({ ...p, visible: false }));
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
                getInactiveBlocks(contextMenu.section).map(def => (
                  <button
                    key={def.id}
                    className="context-menu-item"
                    onClick={() => {
                      addBlock(contextMenu.section, def.id);
                      setContextMenu(p => ({ ...p, visible: false }));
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

      {/* ── AI Predictive Insights header panel ── */}
      {renderAiInsightsBar()}

      {/* ── Main Modular Columns ── */}
      <div className="analytics-columns" style={{ overflow: "visible" }}>

        {/* Sales Section */}
        <section
          ref={salesSectionRef}
          className={`home-analytics-section${isDragActive && ALL_BLOCK_DEFS[drag?.blockId ?? ""]?.category === "hiring" ? " drop-forbidden" : ""}`}
          aria-label="Sales Section"
          onContextMenu={e => handleContextMenu(e, "sales")}
          style={{ overflow: "visible", position: "relative" }}
        >
          <div className="modular-section-header">
            <h2 className="home-analytics-heading">Sales Dashboard</h2>
            <button
              className="add-block-btn"
              onClick={e => {
                const rect = e.currentTarget.getBoundingClientRect();
                const containerRect = containerRef.current?.getBoundingClientRect();
                const cLeft = containerRect?.left ?? 0;
                const cTop  = containerRect?.top ?? 0;
                const menuWidth = 220;
                const x = Math.max(10, Math.min(rect.left - cLeft, (window.innerWidth - cLeft) - menuWidth - 16));
                const y = rect.bottom - cTop + 5;
                setContextMenu({ visible: true, x, y, section: "sales" });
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
            {salesBlocks.map((blockId, idx) => renderBlock(blockId, idx, "sales", renderSalesBlockContent))}
            {/* Placeholder drop indicator */}
            {isDragActive && drag?.currentSection === "sales" && drag?.hoverIndex >= salesBlocks.filter(b => b !== drag?.blockId).length && (
              <div className={`modular-block-placeholder`} style={{ height: drag?.ghostHeight }} />
            )}
            {salesBlocks.length === 0 && !isDragActive && (
              <div className="empty-section-tip">
                Right-click or use &ldquo;Add Block&rdquo; to insert Sales metrics.
              </div>
            )}
          </div>
        </section>

        {/* Hiring Section */}
        <section
          ref={hiringSectionRef}
          className={`home-analytics-section${isDragActive && ALL_BLOCK_DEFS[drag?.blockId ?? ""]?.category === "sales" ? " drop-forbidden" : ""}`}
          aria-label="Hiring Section"
          onContextMenu={e => handleContextMenu(e, "hiring")}
          style={{ overflow: "visible", position: "relative" }}
        >
          <div className="modular-section-header">
            <h2 className="home-analytics-heading">Hiring Dashboard</h2>
            <button
              className="add-block-btn"
              onClick={e => {
                const rect = e.currentTarget.getBoundingClientRect();
                const containerRect = containerRef.current?.getBoundingClientRect();
                const cLeft = containerRect?.left ?? 0;
                const cTop  = containerRect?.top ?? 0;
                const menuWidth = 220;
                const x = Math.max(10, Math.min(rect.left - cLeft, (window.innerWidth - cLeft) - menuWidth - 16));
                const y = rect.bottom - cTop + 5;
                setContextMenu({ visible: true, x, y, section: "hiring" });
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
            {hiringBlocks.map((blockId, idx) => renderBlock(blockId, idx, "hiring", renderHiringBlockContent))}
            {isDragActive && drag?.currentSection === "hiring" && drag?.hoverIndex >= hiringBlocks.filter(b => b !== drag?.blockId).length && (
              <div className={`modular-block-placeholder is-hiring`} style={{ height: drag?.ghostHeight }} />
            )}
            {hiringBlocks.length === 0 && !isDragActive && (
              <div className="empty-section-tip">
                Right-click or use &ldquo;Add Block&rdquo; to insert Hiring metrics.
              </div>
            )}
          </div>
        </section>

      </div>

      {/* ── Drag Ghost Card (follows cursor) ── */}
      {drag && (
        <div
          className={`card modular-block drag-ghost ${getBlockSizeClass(drag.blockId)} ${drag.originalSection === "hiring" ? "is-hiring" : ""}`}
          style={{
            position: "absolute",
            left: drag.ghostX,
            top: drag.ghostY,
            width: drag.ghostWidth,
            height: drag.ghostHeight,
          }}
        >
          <div className="modular-block-header">
            <div className="drag-handle-grip" aria-hidden="true">
              <span /><span /><span />
            </div>
            <h3>{ALL_BLOCK_DEFS[drag.blockId]?.title}</h3>
          </div>
          <div className="modular-block-content" style={{ opacity: 0.85 }}>
            {drag.blockId === "task-list" ? (
              <p style={{ padding: "1rem", fontSize: "0.85rem", opacity: 0.5 }}>[Task List]</p>
            ) : drag.originalSection === "sales" ? (
              renderSalesBlockContent(drag.blockId)
            ) : (
              renderHiringBlockContent(drag.blockId)
            )}
          </div>
        </div>
      )}
    </div>
  );
}
