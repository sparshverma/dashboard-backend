"use client";

import React from "react";
import { Chart, CategoryScale, LinearScale, BarElement, ArcElement, PointElement, LineElement, Tooltip, Legend } from "chart.js";
import { Bar, Doughnut, Line } from "react-chartjs-2";
import { TaskList } from "./TaskList";
import { buildDashboardInsight } from "./DashboardInsightEngine";
import { formatCurrency } from "../lib/currency";

Chart.register(CategoryScale, LinearScale, BarElement, ArcElement, PointElement, LineElement, Tooltip, Legend);

type SalesTrend = {
  totalLeads?: number;
  pipelineValue?: number;
  wonValue?: number;
};

type HiringFunnel = {
  totalApplicants?: number;
  stageCounts?: Record<string, number>;
};

type SalesForecast = {
  forecastRevenue?: number;
  weightedPipelineValue?: number;
  confidenceScore?: number;
  trendPercentage?: number;
  trendDirection?: "up" | "down" | "flat";
  winningSignals?: Array<{ label: string; value: number }>;
};

type RecommendationItem = {
  id: string;
  score: number;
  reason: string;
};

type RecommendationSummary = {
  models?: {
    leads?: string;
    applicants?: string;
    narrative?: string;
  };
  salesCurrencyCode?: string;
  analysis?: {
    model: string;
    summary: string;
    highlights: string[];
    actions: string[];
    riskLevel: "low" | "medium" | "high";
    source?: "openai" | "heuristic";
    generatedAt?: string;
    salesCurrencyCode?: string;
  };
  topLeads?: RecommendationItem[];
  topApplicants?: RecommendationItem[];
};

type DashboardWidgetContext = {
  salesCurrencyCode?: string;
  salesTrend: SalesTrend | null;
  hiringFunnel: HiringFunnel | null;
  salesForecast: SalesForecast | null;
  recommendations: RecommendationSummary | null;
};

type WidgetDefinition = {
  id: string;
  title: string;
  span?: "default" | "wide";
  render: () => React.ReactNode;
};

function ConfidenceBar({ score }: { score: number }) {
  const percentage = Math.min(Math.max(score * 100, 0), 100);
  const tone = percentage < 40 ? "warn" : percentage < 70 ? "violet" : "accent";

  return (
    <div className="confidence-container">
      <div className="confidence-label">
        <span>Confidence</span>
        <span>{percentage.toFixed(0)}%</span>
      </div>
      <div className="confidence-track">
        <progress className={`confidence-progress confidence-progress--${tone}`} value={percentage} max={100} />
      </div>
    </div>
  );
}

function TrendBadge({ value, label }: { value: number; label: string }) {
  const isPositive = value >= 0;
  return (
    <div className={`trend-indicator ${isPositive ? "positive" : "negative"}`}>
      <span>{isPositive ? "↑" : "↓"}</span>
      <span>{Math.abs(value)}%</span>
      <span className="trend-label">{label}</span>
    </div>
  );
}

function chartLegendOptions() {
  return { plugins: { legend: { position: "bottom" as const } } };
}

function buildSalesData(salesTrend: SalesTrend | null) {
  return {
    labels: ["Pipeline", "Won"],
    datasets: [
      {
        label: "Value",
        data: [salesTrend?.pipelineValue ?? 0, salesTrend?.wonValue ?? 0],
        backgroundColor: ["#14b8a6", "#8b5cf6"],
      },
    ],
  };
}

function buildFunnelData(hiringFunnel: HiringFunnel | null) {
  return {
    labels: Object.keys(hiringFunnel?.stageCounts ?? {}),
    datasets: [
      {
        data: Object.values(hiringFunnel?.stageCounts ?? {}),
        backgroundColor: ["#14b8a6", "#2dd4bf", "#8b5cf6", "#a855f7", "#0f172a", "#1e293b"],
      },
    ],
  };
}

function buildPerformanceData() {
  return {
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
  };
}

function buildWidgets(context: DashboardWidgetContext): WidgetDefinition[] {
  const salesCurrencyCode = context.recommendations?.salesCurrencyCode ?? context.salesCurrencyCode ?? "USD";
  const forecastRevenue = context.salesForecast?.forecastRevenue ?? 0;
  const weightedPipelineValue = context.salesForecast?.weightedPipelineValue ?? 0;
  const confidenceScore = (context.salesForecast?.confidenceScore ?? 0) / 100;
  const forecastTrend = context.salesForecast?.trendPercentage ?? 0;
  const forecastDirection = context.salesForecast?.trendDirection ?? "flat";

  return [
    {
      id: "ai-insight-brief",
      title: "AI Insight Brief",
      span: "wide",
      render: () => {
        const insight = buildDashboardInsight(context);

        return (
          <div className="dashboard-widget-stack">
            <p className="ai-model-tag">Model: {insight.model}</p>
            <p className="dashboard-insight-summary">{insight.summary}</p>
            <div className={`dashboard-risk-badge dashboard-risk-badge--${insight.riskLevel}`}>
              Risk level: {insight.riskLevel}
            </div>
            <div className="dashboard-insight-columns">
              <div>
                <h4>Highlights</h4>
                <ul className="dashboard-insight-list dashboard-insight-list--compact">
                  {insight.highlights.map((highlight) => (
                    <li key={highlight}>{highlight}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h4>Recommended Actions</h4>
                <ul className="dashboard-insight-list dashboard-insight-list--compact">
                  {insight.actions.map((action) => (
                    <li key={action}>{action}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        );
      },
    },
    {
      id: "sales-summary",
      title: "Sales Summary",
      render: () => (
        <div className="dashboard-widget-stack">
          <div className="metric-header">
            <h3>Total Leads</h3>
            <TrendBadge value={12} label="vs last month" />
          </div>
          <strong className="dashboard-widget-value dashboard-widget-value--accent">{context.salesTrend?.totalLeads ?? 0}</strong>
          <p className="empty-state">Pipeline value: {formatCurrency(context.salesTrend?.pipelineValue ?? 0, salesCurrencyCode)}</p>
        </div>
      ),
    },
    {
      id: "sales-forecast",
      title: "Sales Forecast",
      render: () => (
        <div className="dashboard-widget-stack">
          <div className="metric-header">
            <h3>Projected Revenue</h3>
            <TrendBadge
              value={forecastTrend}
              label={forecastDirection === "up" ? "rising" : forecastDirection === "down" ? "falling" : "steady"}
            />
          </div>
          <strong className="dashboard-widget-value dashboard-widget-value--violet">{formatCurrency(forecastRevenue, salesCurrencyCode)}</strong>
          <p className="empty-state">Weighted pipeline: {formatCurrency(weightedPipelineValue, salesCurrencyCode)}</p>
          <ConfidenceBar score={confidenceScore} />
          <ul className="dashboard-insight-list" aria-label="Forecast signals">
            {(context.salesForecast?.winningSignals ?? []).map((signal) => (
              <li key={signal.label}>
                <span>{signal.label}</span>
                <strong>{formatCurrency(signal.value, salesCurrencyCode)}</strong>
              </li>
            ))}
          </ul>
        </div>
      ),
    },
    {
      id: "sales-trend-chart",
      title: "Sales Value Trend",
      span: "wide",
      render: () => (
        context.salesTrend?.pipelineValue === 0 && context.salesTrend?.wonValue === 0 ? (
          <p className="empty-state">No sales data available yet. Ingest leads to see trends.</p>
        ) : (
          <Bar data={buildSalesData(context.salesTrend)} options={chartLegendOptions()} />
        )
      ),
    },
    {
      id: "hiring-funnel-chart",
      title: "Hiring Funnel",
      span: "wide",
      render: () => (
        Object.keys(context.hiringFunnel?.stageCounts ?? {}).length === 0 ? (
          <p className="empty-state">No applicant data yet. Sync hiring data to see the funnel.</p>
        ) : (
          <Doughnut data={buildFunnelData(context.hiringFunnel)} options={chartLegendOptions()} />
        )
      ),
    },
    {
      id: "performance-snapshot",
      title: "Performance Snapshot",
      span: "wide",
      render: () => <Line data={buildPerformanceData()} />,
    },
    {
      id: "ai-top-leads",
      title: "AI: Top Leads",
      render: () => (
        <div className="dashboard-widget-stack">
          {context.recommendations?.models?.leads && <p className="ai-model-tag">Model: {context.recommendations.models.leads}</p>}
          {(context.recommendations?.topLeads ?? []).length === 0 ? (
            <p className="empty-state">No AI recommendations available.</p>
          ) : (
            <ul aria-label="Top lead recommendations" className="ai-recommendation-list">
              {(context.recommendations?.topLeads ?? []).map((lead) => (
                <li key={lead.id} className="ai-recommendation-item">
                  <div className="ai-recommendation-header">
                    <span>{lead.id}</span>
                    <span className="dashboard-widget-score dashboard-widget-score--accent">{(Number(lead.score) * 100).toFixed(0)}% Match</span>
                  </div>
                  <p className="ai-recommendation-reason">{lead.reason}</p>
                  <ConfidenceBar score={Number(lead.score)} />
                </li>
              ))}
            </ul>
          )}
        </div>
      ),
    },
    {
      id: "ai-top-applicants",
      title: "AI: Top Applicants",
      render: () => (
        <div className="dashboard-widget-stack">
          {context.recommendations?.models?.applicants && (
            <p className="ai-model-tag">Model: {context.recommendations.models.applicants}</p>
          )}
          {(context.recommendations?.topApplicants ?? []).length === 0 ? (
            <p className="empty-state">No applicant recommendations available.</p>
          ) : (
            <ul aria-label="Top applicant recommendations" className="ai-recommendation-list">
              {(context.recommendations?.topApplicants ?? []).map((applicant) => (
                <li key={applicant.id} className="ai-recommendation-item">
                  <div className="ai-recommendation-header">
                    <span>{applicant.id}</span>
                    <span className="dashboard-widget-score dashboard-widget-score--violet">{(Number(applicant.score) * 100).toFixed(0)}% Fit</span>
                  </div>
                  <p className="ai-recommendation-reason">{applicant.reason}</p>
                  <ConfidenceBar score={Number(applicant.score)} />
                </li>
              ))}
            </ul>
          )}
        </div>
      ),
    },
    {
      id: "task-list",
      title: "Tasks",
      render: () => <TaskList />,
    },
  ];
}

export function DashboardWidgetRegistry({ context }: { context: DashboardWidgetContext }) {
  const widgets = buildWidgets(context);

  return (
    <section className="dashboard-widget-grid" aria-label="Dashboard widgets">
      {widgets.map((widget) => (
        <article key={widget.id} className={`card dashboard-widget dashboard-widget--${widget.span ?? "default"}`}>
          <div className="dashboard-widget-header">
            <p className="dashboard-widget-kicker">Registry</p>
            <h3>{widget.title}</h3>
          </div>
          {widget.render()}
        </article>
      ))}
    </section>
  );
}
