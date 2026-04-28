"use client";

import { useEffect, useState } from "react";
import { API_BASE, fetchWithAuth } from "../lib/auth";

type Plugin = {
  key: string;
  name: string;
  status: string;
  description?: string;
  configurable?: boolean;
  syncStatus?: PluginSyncStatus | null;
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

const ONBOARDING_REFRESH_STORAGE_KEY = "zitboard-onboarding-config-updated-at";

type OnboardingStatusResponse = {
  steps?: Array<{ stepKey: string; payload: Record<string, unknown> }>;
};

type SourceConfig = {
  salesSource: string;
  salesGoogleSheetsLink: string;
  salesCurrencyCode: string;
  hiringSource: string;
  hiringSyncMode: string;
  hiringGoogleSheetsLink: string;
  hiringCsvLink: string;
};

type PluginSyncStatus = {
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  errorCode: string | null;
  message: string | null;
  importedCount: number;
};

type RefreshFeedback = {
  plugin: string;
  tone: "success" | "warning" | "error";
  message: string;
};

const DEFAULT_SOURCE_CONFIG: SourceConfig = {
  salesSource: "Not configured",
  salesGoogleSheetsLink: "",
  salesCurrencyCode: "",
  hiringSource: "Not configured",
  hiringSyncMode: "",
  hiringGoogleSheetsLink: "",
  hiringCsvLink: "",
};

function getStepPayload(status: OnboardingStatusResponse | null, stepKey: string) {
  const payload = status?.steps?.find((step) => step.stepKey === stepKey)?.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return {} as Record<string, unknown>;
  }
  return payload;
}

function toSourceConfig(status: OnboardingStatusResponse | null): SourceConfig {
  const sales = getStepPayload(status, "sales-required");
  const hiring = getStepPayload(status, "hiring-required");

  return {
    salesSource: typeof sales.source === "string" && sales.source.trim() ? sales.source.trim() : DEFAULT_SOURCE_CONFIG.salesSource,
    salesGoogleSheetsLink: typeof sales.googleSheetsLink === "string" ? sales.googleSheetsLink.trim() : "",
    salesCurrencyCode: typeof sales.currency === "string" && sales.currency.trim() ? sales.currency.trim().toUpperCase() : DEFAULT_SOURCE_CONFIG.salesCurrencyCode,
    hiringSource: typeof hiring.source === "string" && hiring.source.trim() ? hiring.source.trim() : DEFAULT_SOURCE_CONFIG.hiringSource,
    hiringSyncMode: typeof hiring.syncMode === "string" ? hiring.syncMode.trim() : "",
    hiringGoogleSheetsLink: typeof hiring.googleSheetsLink === "string" ? hiring.googleSheetsLink.trim() : "",
    hiringCsvLink: typeof hiring.csvLink === "string" ? hiring.csvLink.trim() : "",
  };
}

function truncateLink(value: string, max = 48) {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1)}...`;
}

function formatTimestamp(value: string | null | undefined) {
  if (!value) return "Never";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function isStructuredSyncFailure(payload: unknown): payload is {
  ok?: boolean;
  message?: string;
  errorCode?: string;
  sync?: { ok?: boolean; message?: string; errorCode?: string };
  recordSync?: { ok?: boolean; message?: string; errorCode?: string };
} {
  return typeof payload === "object" && payload !== null;
}

export function PluginSetup() {
  const [plugins, setPlugins] = useState<Plugin[]>([]);
  const [salesStats, setSalesStats] = useState<IngestionStats | null>(null);
  const [hiringStats, setHiringStats] = useState<IngestionStats | null>(null);
  const [sourceConfig, setSourceConfig] = useState<SourceConfig>(DEFAULT_SOURCE_CONFIG);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const [refreshFeedback, setRefreshFeedback] = useState<RefreshFeedback | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [pluginRes, salesStatsRes, hiringStatsRes, onboardingRes] = await Promise.all([
        fetchWithAuth(`${API_BASE}/plugins`, {}),
        fetchWithAuth(`${API_BASE}/sales/jobs/stats`, {}),
        fetchWithAuth(`${API_BASE}/hiring/jobs/stats`, {}),
        fetchWithAuth(`${API_BASE}/onboarding/status`, {}),
      ]);

      if (pluginRes.ok) setPlugins((await pluginRes.json()) as Plugin[]);
      if (salesStatsRes.ok) setSalesStats((await salesStatsRes.json()) as IngestionStats);
      if (hiringStatsRes.ok) setHiringStats((await hiringStatsRes.json()) as IngestionStats);
      if (onboardingRes.ok) {
        const onboardingStatus = (await onboardingRes.json()) as OnboardingStatusResponse;
        setSourceConfig(toSourceConfig(onboardingStatus));
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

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
    void load();
  }, [refreshToken]);

  async function refreshAggregates(plugin: string) {
    setRefreshing(true);
    setRefreshFeedback(null);
    try {
      const response = await fetchWithAuth(`${API_BASE}/plugins/analytics/refresh/${plugin}`, { method: "POST" });
      const payload = response.ok ? await response.json().catch(() => null) : null;

      if (response.ok && isStructuredSyncFailure(payload)) {
        const syncFailure =
          payload.ok === false
            ? payload
            : payload.sync?.ok === false
              ? payload.sync
              : payload.recordSync?.ok === false
                ? payload.recordSync
                : null;

        if (syncFailure) {
          setRefreshFeedback({
            plugin,
            tone: "warning",
            message: syncFailure.message || syncFailure.errorCode || "Refresh completed with diagnostics.",
          });
        } else {
          setRefreshFeedback({
            plugin,
            tone: "success",
            message: "Refresh completed successfully.",
          });
        }
      } else if (!response.ok) {
        setRefreshFeedback({
          plugin,
          tone: "error",
          message: "Refresh request failed before a sync result could be returned.",
        });
      }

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
          <div className="skeleton-block plugin-skeleton-block" />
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

  function renderSyncStatus(plugin: Plugin) {
    if (!plugin.syncStatus) {
      return <p className="empty-state">No connector status has been recorded yet.</p>;
    }

    const { syncStatus } = plugin;
    const tone = syncStatus.errorCode ? "error" : "success";

    return (
      <div className={`card ${tone === "error" ? "error-card" : ""}`}>
        <h4>Latest Connector Status</h4>
        <p><strong>Last attempt:</strong> {formatTimestamp(syncStatus.lastAttemptAt)}</p>
        <p><strong>Last success:</strong> {formatTimestamp(syncStatus.lastSuccessAt)}</p>
        <p><strong>Imported rows:</strong> {syncStatus.importedCount}</p>
        {syncStatus.errorCode ? <p><strong>Error code:</strong> {syncStatus.errorCode}</p> : null}
        {syncStatus.message ? <p>{syncStatus.message}</p> : <p className="empty-state">No connector errors recorded.</p>}
      </div>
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
            {refreshFeedback?.plugin === plugin.key ? (
              <p
                role="status"
                className={refreshFeedback.tone === "error" ? "error-text" : refreshFeedback.tone === "warning" ? "warning-text" : "success-text"}
              >
                {refreshFeedback.message}
              </p>
            ) : null}

            {plugin.key === "sales" && (
              <>
                <p><strong>Configured source:</strong> {sourceConfig.salesSource}</p>
                <p><strong>Detected currency:</strong> {sourceConfig.salesCurrencyCode || "Not detected yet"}</p>
                {sourceConfig.salesSource === "google-sheets" && sourceConfig.salesGoogleSheetsLink && (
                  <p>
                    <strong>Sheet:</strong>{" "}
                    <a href={sourceConfig.salesGoogleSheetsLink} target="_blank" rel="noopener noreferrer">
                      {truncateLink(sourceConfig.salesGoogleSheetsLink)}
                    </a>
                  </p>
                )}
                {renderSyncStatus(plugin)}
                <h4>Ingestion Stats</h4>
                {renderStats("Sales", salesStats)}
                <div className="plugin-actions-row">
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
                <p><strong>Configured source:</strong> {sourceConfig.hiringSource}</p>
                {sourceConfig.hiringSyncMode ? <p><strong>Sync mode:</strong> {sourceConfig.hiringSyncMode}</p> : null}
                {sourceConfig.hiringSyncMode === "google-sheets" && sourceConfig.hiringGoogleSheetsLink && (
                  <p>
                    <strong>Sheet:</strong>{" "}
                    <a href={sourceConfig.hiringGoogleSheetsLink} target="_blank" rel="noopener noreferrer">
                      {truncateLink(sourceConfig.hiringGoogleSheetsLink)}
                    </a>
                  </p>
                )}
                {sourceConfig.hiringSyncMode === "csv-link" && sourceConfig.hiringCsvLink && (
                  <p>
                    <strong>CSV:</strong>{" "}
                    <a href={sourceConfig.hiringCsvLink} target="_blank" rel="noopener noreferrer">
                      {truncateLink(sourceConfig.hiringCsvLink)}
                    </a>
                  </p>
                )}
                {renderSyncStatus(plugin)}
                <h4>Ingestion Stats</h4>
                {renderStats("Hiring", hiringStats)}
                <div className="plugin-actions-row">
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
