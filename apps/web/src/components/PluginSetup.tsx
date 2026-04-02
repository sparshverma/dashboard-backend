"use client";

import { useEffect, useState } from "react";
import { fetchWithAuth } from "../lib/auth";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
const TENANT = process.env.NEXT_PUBLIC_DEFAULT_TENANT || "demo-tenant";

type Plugin = {
  key: string;
  name: string;
  status: string;
  description?: string;
  configurable?: boolean;
};

type IngestionStats = {
  totalJobs: number;
  completed: number;
  failed: number;
  partial: number;
  running: number;
  totalProcessed: number;
  totalFailed: number;
  totalDuplicates: number;
};

export function PluginSetup() {
  const [plugins, setPlugins] = useState<Plugin[]>([]);
  const [salesStats, setSalesStats] = useState<IngestionStats | null>(null);
  const [hiringStats, setHiringStats] = useState<IngestionStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [pluginRes, salesStatsRes, hiringStatsRes] = await Promise.all([
        fetchWithAuth(`${API_BASE}/plugins`, {}, TENANT),
        fetchWithAuth(`${API_BASE}/sales/jobs/stats`, {}, TENANT),
        fetchWithAuth(`${API_BASE}/hiring/jobs/stats`, {}, TENANT),
      ]);

      if (pluginRes.ok) setPlugins((await pluginRes.json()) as Plugin[]);
      if (salesStatsRes.ok) setSalesStats((await salesStatsRes.json()) as IngestionStats);
      if (hiringStatsRes.ok) setHiringStats((await hiringStatsRes.json()) as IngestionStats);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function refreshAggregates(plugin: string) {
    setRefreshing(true);
    try {
      await fetchWithAuth(`${API_BASE}/plugins/analytics/refresh/${plugin}`, { method: "POST" }, TENANT);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }

  if (loading) {
    return (
      <section aria-busy="true" aria-label="Loading plugins">
        <div className="loading-skeleton">
          <div className="skeleton-block" style={{ height: "200px" }} />
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="card error-card" role="alert">
        <h3>Plugin Error</h3>
        <p>{error}</p>
        <button onClick={() => void load()}>Retry</button>
      </section>
    );
  }

  function renderStats(label: string, stats: IngestionStats | null) {
    if (!stats) return <p className="empty-state">No ingestion data available.</p>;
    return (
      <dl className="billing-grid" aria-label={`${label} ingestion statistics`}>
        <dt>Total Jobs</dt><dd>{stats.totalJobs}</dd>
        <dt>Completed</dt><dd>{stats.completed}</dd>
        <dt>Failed</dt><dd>{stats.failed}</dd>
        <dt>Partial</dt><dd>{stats.partial}</dd>
        <dt>Running</dt><dd>{stats.running}</dd>
        <dt>Records Processed</dt><dd>{stats.totalProcessed}</dd>
        <dt>Records Failed</dt><dd>{stats.totalFailed}</dd>
        <dt>Duplicates Skipped</dt><dd>{stats.totalDuplicates}</dd>
      </dl>
    );
  }

  return (
    <section aria-label="Plugin configuration">
      <h2>Plugin Configuration</h2>
      <div className="plugin-grid">
        {plugins.map((plugin) => (
          <article key={plugin.key} className="card plugin-card">
            <h3>
              <span className={`status-indicator status-indicator--${plugin.status}`} aria-label={`Status: ${plugin.status}`} />
              {plugin.name}
            </h3>
            <p>{plugin.description || "No description"}</p>
            <p><strong>Status:</strong> {plugin.status}</p>

            {plugin.key === "sales" && (
              <>
                <h4>Ingestion Stats</h4>
                {renderStats("Sales", salesStats)}
                <div style={{ marginTop: "0.5rem", display: "flex", gap: "0.5rem" }}>
                  <button onClick={() => void refreshAggregates("sales")} disabled={refreshing}>
                    Refresh Sales Aggregates
                  </button>
                  <a href={`${API_BASE}/sales/export?format=csv`} target="_blank" rel="noopener noreferrer">
                    <button type="button">Export CSV</button>
                  </a>
                </div>
              </>
            )}

            {plugin.key === "hiring" && (
              <>
                <h4>Ingestion Stats</h4>
                {renderStats("Hiring", hiringStats)}
                <div style={{ marginTop: "0.5rem", display: "flex", gap: "0.5rem" }}>
                  <button onClick={() => void refreshAggregates("hiring")} disabled={refreshing}>
                    Refresh Hiring Aggregates
                  </button>
                  <a href={`${API_BASE}/hiring/export?format=csv`} target="_blank" rel="noopener noreferrer">
                    <button type="button">Export CSV</button>
                  </a>
                </div>
              </>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
