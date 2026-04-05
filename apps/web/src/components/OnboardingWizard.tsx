"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { API_BASE, fetchWithAuth } from "../lib/auth";

const TENANT = process.env.NEXT_PUBLIC_DEFAULT_TENANT || "demo-tenant";

type PluginScope = "sales" | "hiring" | "both";
type StepKey =
  | "plugin-selection"
  | "common-workspace"
  | "common-crm"
  | "sales-required"
  | "hiring-required"
  | "review";

type StatusResponse = {
  status: "not_started" | "in_progress" | "completed";
  pluginScope: PluginScope | null;
  currentStep: string | null;
  completedAt: string | null;
  steps: Array<{ stepKey: string; payload: Record<string, unknown> }>;
};

function isPluginScope(value: string): value is PluginScope {
  return value === "sales" || value === "hiring" || value === "both";
}

function flowForScope(scope: PluginScope | null): StepKey[] {
  const base: StepKey[] = ["plugin-selection", "common-workspace", "common-crm"];
  if (scope === "sales") return [...base, "sales-required", "review"];
  if (scope === "hiring") return [...base, "hiring-required", "review"];
  if (scope === "both") return [...base, "sales-required", "hiring-required", "review"];
  return ["plugin-selection"];
}

export function OnboardingWizard() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pluginScope, setPluginScope] = useState<PluginScope | null>(null);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);

  const [organizationName, setOrganizationName] = useState("");
  const [timezone, setTimezone] = useState("");
  const [dedupKey, setDedupKey] = useState("externalId");

  const [salesSource, setSalesSource] = useState("crm");
  const [salesExternalId, setSalesExternalId] = useState("");
  const [salesCompanyName, setSalesCompanyName] = useState("");
  const [salesValueEstimate, setSalesValueEstimate] = useState("0");
  const [salesStatus, setSalesStatus] = useState("new");

  const [hiringSource, setHiringSource] = useState("google-form");
  const [hiringExternalId, setHiringExternalId] = useState("");
  const [hiringFullName, setHiringFullName] = useState("");
  const [hiringEmail, setHiringEmail] = useState("");
  const [hiringStage, setHiringStage] = useState("applied");
  const [hiringSyncMode, setHiringSyncMode] = useState("manual");
  const [spreadsheetId, setSpreadsheetId] = useState("");
  const [serviceAccountJson, setServiceAccountJson] = useState("");

  const steps = useMemo(() => flowForScope(pluginScope), [pluginScope]);
  const currentStep = steps[currentStepIndex] || "plugin-selection";

  useEffect(() => {
    let cancelled = false;

    async function loadStatus() {
      setLoading(true);
      setError(null);

      try {
        const res = await fetchWithAuth(`${API_BASE}/onboarding/status`, {}, TENANT);
        if (res.status === 404 || res.status === 204) {
          if (cancelled) return;
          setPluginScope(null);
          setCurrentStepIndex(0);
          return;
        }

        if (!res.ok) {
          throw new Error("Failed to load onboarding status");
        }

        const data = (await res.json()) as StatusResponse;
        if (cancelled) return;

        if (data.status === "completed") {
          router.replace("/");
          return;
        }

        if (data.pluginScope && isPluginScope(data.pluginScope)) {
          setPluginScope(data.pluginScope);
        }

        const payloadByStep = new Map(data.steps.map((s) => [s.stepKey, s.payload]));

        const workspacePayload = payloadByStep.get("common-workspace");
        if (workspacePayload) {
          setOrganizationName(String(workspacePayload.organizationName || ""));
          setTimezone(String(workspacePayload.timezone || ""));
        }

        const crmPayload = payloadByStep.get("common-crm");
        if (crmPayload) {
          setDedupKey(String(crmPayload.dedupKey || "externalId"));
        }

        const salesPayload = payloadByStep.get("sales-required");
        if (salesPayload) {
          setSalesSource(String(salesPayload.source || "crm"));
          setSalesExternalId(String(salesPayload.externalId || ""));
          setSalesCompanyName(String(salesPayload.companyName || ""));
          setSalesValueEstimate(String(salesPayload.valueEstimate || "0"));
          setSalesStatus(String(salesPayload.status || "new"));
        }

        const hiringPayload = payloadByStep.get("hiring-required");
        if (hiringPayload) {
          setHiringSource(String(hiringPayload.source || "google-form"));
          setHiringExternalId(String(hiringPayload.externalId || ""));
          setHiringFullName(String(hiringPayload.fullName || ""));
          setHiringEmail(String(hiringPayload.email || ""));
          setHiringStage(String(hiringPayload.stage || "applied"));
          setHiringSyncMode(String(hiringPayload.syncMode || "manual"));
          setSpreadsheetId(String(hiringPayload.spreadsheetId || ""));
          setServiceAccountJson(String(hiringPayload.serviceAccountJson || ""));
        }

        const resolvedScope = data.pluginScope && isPluginScope(data.pluginScope) ? data.pluginScope : null;
        const flow = flowForScope(resolvedScope);
        const completed = new Set(data.steps.map((step) => step.stepKey));
        const nextStep = flow.find((step) => !completed.has(step)) || flow[flow.length - 1] || "plugin-selection";
        setCurrentStepIndex(Math.max(flow.indexOf(nextStep), 0));
      } catch (e) {
        setError((e as Error).message);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadStatus();

    return () => {
      cancelled = true;
    };
  }, [router]);

  function validateCurrentStep(step: StepKey): string | null {
    if (step === "plugin-selection") {
      if (!pluginScope) return "Select Sales, Hiring, or Both to continue.";
    }

    if (step === "common-workspace") {
      if (!organizationName.trim()) return "Organization name is required.";
      if (!timezone.trim()) return "Timezone is required.";
    }

    if (step === "common-crm") {
      if (!dedupKey.trim()) return "A dedup key is required.";
    }

    if (step === "sales-required") {
      if (!salesSource.trim() || !salesExternalId.trim() || !salesCompanyName.trim()) {
        return "Sales source, externalId, and company name are required.";
      }
      if (Number.isNaN(Number(salesValueEstimate))) {
        return "Sales value estimate must be a valid number.";
      }
      if (!["new", "contacted", "qualified", "won", "lost"].includes(salesStatus)) {
        return "Sales status is invalid.";
      }
    }

    if (step === "hiring-required") {
      if (!hiringSource.trim() || !hiringExternalId.trim() || !hiringFullName.trim() || !hiringEmail.trim()) {
        return "Hiring source, externalId, full name, and email are required.";
      }
      if (!["applied", "screening", "interview", "offer", "hired", "rejected"].includes(hiringStage)) {
        return "Hiring stage is invalid.";
      }
      if (hiringSyncMode === "google-sheets") {
        if (!spreadsheetId.trim() || !serviceAccountJson.trim()) {
          return "Spreadsheet ID and service account JSON are required for Google Sheets sync.";
        }
      }
    }

    return null;
  }

  async function saveStep(step: StepKey) {
    if (step === "plugin-selection") {
      if (!pluginScope) throw new Error("Plugin scope is required");

      const res = await fetchWithAuth(
        `${API_BASE}/onboarding/start`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pluginScope }),
        },
        TENANT,
      );

      if (!res.ok) {
        try {
          const body = (await res.json()) as { message?: string | string[] };
          if (Array.isArray(body.message)) throw new Error(body.message.join(", "));
          if (body.message) throw new Error(body.message);
        } catch (e) {
          if (e instanceof Error) throw e;
        }

        throw new Error("Failed to save plugin selection");
      }
      return;
    }

    let payload: Record<string, unknown> = {};

    if (step === "common-workspace") {
      payload = { organizationName: organizationName.trim(), timezone: timezone.trim() };
    } else if (step === "common-crm") {
      payload = { dedupKey: dedupKey.trim() };
    } else if (step === "sales-required") {
      payload = {
        source: salesSource.trim(),
        externalId: salesExternalId.trim(),
        companyName: salesCompanyName.trim(),
        valueEstimate: Number(salesValueEstimate),
        status: salesStatus,
      };
    } else if (step === "hiring-required") {
      payload = {
        source: hiringSource.trim(),
        externalId: hiringExternalId.trim(),
        fullName: hiringFullName.trim(),
        email: hiringEmail.trim(),
        stage: hiringStage,
        syncMode: hiringSyncMode,
        spreadsheetId: spreadsheetId.trim(),
        serviceAccountJson: serviceAccountJson.trim(),
      };
    } else if (step === "review") {
      payload = {
        ready: true,
        pluginScope,
      };
    }

    const res = await fetchWithAuth(
      `${API_BASE}/onboarding/step`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stepKey: step, payload }),
      },
      TENANT,
    );

    if (!res.ok) {
      const fallback = "Failed to save onboarding step";
      try {
        const body = (await res.json()) as { message?: string | string[] };
        if (Array.isArray(body.message)) throw new Error(body.message.join(", "));
        if (body.message) throw new Error(body.message);
      } catch (e) {
        if (e instanceof Error) throw e;
      }
      throw new Error(fallback);
    }
  }

  async function onNext() {
    setError(null);

    const validationError = validateCurrentStep(currentStep);
    if (validationError) {
      setError(validationError);
      return;
    }

    setSubmitting(true);
    try {
      await saveStep(currentStep);

      if (currentStep === "review") {
        const completeRes = await fetchWithAuth(
          `${API_BASE}/onboarding/complete`,
          { method: "POST" },
          TENANT,
        );

        if (!completeRes.ok) {
          throw new Error("Failed to complete onboarding");
        }

        router.replace("/");
        return;
      }

      setCurrentStepIndex((idx) => Math.min(idx + 1, steps.length - 1));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  function onBack() {
    setError(null);
    setCurrentStepIndex((idx) => Math.max(idx - 1, 0));
  }

  if (loading) {
    return (
      <section aria-busy="true" aria-label="Loading onboarding wizard">
        <div className="loading-skeleton">
          <div className="skeleton-block onboarding-skeleton-block-large" />
        </div>
      </section>
    );
  }

  return (
    <section className="onboarding-shell onboarding-wizard-shell" aria-label="Onboarding wizard">
      <header className="onboarding-header">
        <h1>Setup your workspace</h1>
        <p>
          Choose plugin scope first, then complete only the required fields needed for CRM and plugin ingestion.
        </p>
      </header>

      <div className="onboarding-progress" aria-label="Onboarding progress">
        <progress className="onboarding-progress-bar" value={currentStepIndex + 1} max={steps.length} />
        <small>
          Step {currentStepIndex + 1} of {steps.length}: {currentStep}
        </small>
      </div>

      <div className="onboarding-step-transition" key={currentStep}>
        <article className="card onboarding-card">
          {currentStep === "plugin-selection" && (
            <div className="onboarding-step-grid">
              <label className="onboarding-option">
                <input
                  type="radio"
                  name="pluginScope"
                  checked={pluginScope === "sales"}
                  onChange={() => setPluginScope("sales")}
                />
                <span>Sales plugin only</span>
              </label>
              <label className="onboarding-option">
                <input
                  type="radio"
                  name="pluginScope"
                  checked={pluginScope === "hiring"}
                  onChange={() => setPluginScope("hiring")}
                />
                <span>Hiring plugin only</span>
              </label>
              <label className="onboarding-option">
                <input
                  type="radio"
                  name="pluginScope"
                  checked={pluginScope === "both"}
                  onChange={() => setPluginScope("both")}
                />
                <span>Both Sales and Hiring</span>
              </label>
            </div>
          )}

          {currentStep === "common-workspace" && (
            <div className="onboarding-step-grid">
              <label>
                Organization name
                <input value={organizationName} onChange={(e) => setOrganizationName(e.target.value)} />
              </label>
              <label>
                Timezone
                <input value={timezone} onChange={(e) => setTimezone(e.target.value)} placeholder="UTC" />
              </label>
            </div>
          )}

          {currentStep === "common-crm" && (
            <div className="onboarding-step-grid">
              <label>
                Dedup key
                <select value={dedupKey} onChange={(e) => setDedupKey(e.target.value)}>
                  <option value="externalId">externalId</option>
                  <option value="email">email</option>
                </select>
              </label>
            </div>
          )}

          {currentStep === "sales-required" && (
            <div className="onboarding-step-grid">
              <label>
                Sales source
                <input value={salesSource} onChange={(e) => setSalesSource(e.target.value)} />
              </label>
              <label>
                Sales externalId
                <input value={salesExternalId} onChange={(e) => setSalesExternalId(e.target.value)} />
              </label>
              <label>
                Company name
                <input value={salesCompanyName} onChange={(e) => setSalesCompanyName(e.target.value)} />
              </label>
              <label>
                Value estimate
                <input
                  type="number"
                  value={salesValueEstimate}
                  onChange={(e) => setSalesValueEstimate(e.target.value)}
                />
              </label>
              <label>
                Status
                <select value={salesStatus} onChange={(e) => setSalesStatus(e.target.value)}>
                  <option value="new">new</option>
                  <option value="contacted">contacted</option>
                  <option value="qualified">qualified</option>
                  <option value="won">won</option>
                  <option value="lost">lost</option>
                </select>
              </label>
            </div>
          )}

          {currentStep === "hiring-required" && (
            <div className="onboarding-step-grid">
              <label>
                Hiring source
                <input value={hiringSource} onChange={(e) => setHiringSource(e.target.value)} />
              </label>
              <label>
                Hiring externalId
                <input value={hiringExternalId} onChange={(e) => setHiringExternalId(e.target.value)} />
              </label>
              <label>
                Full name
                <input value={hiringFullName} onChange={(e) => setHiringFullName(e.target.value)} />
              </label>
              <label>
                Email
                <input type="email" value={hiringEmail} onChange={(e) => setHiringEmail(e.target.value)} />
              </label>
              <label>
                Stage
                <select value={hiringStage} onChange={(e) => setHiringStage(e.target.value)}>
                  <option value="applied">applied</option>
                  <option value="screening">screening</option>
                  <option value="interview">interview</option>
                  <option value="offer">offer</option>
                  <option value="hired">hired</option>
                  <option value="rejected">rejected</option>
                </select>
              </label>
              <label>
                Sync mode
                <select value={hiringSyncMode} onChange={(e) => setHiringSyncMode(e.target.value)}>
                  <option value="manual">manual</option>
                  <option value="google-sheets">google-sheets</option>
                </select>
              </label>
              {hiringSyncMode === "google-sheets" && (
                <>
                  <label>
                    Spreadsheet ID
                    <input value={spreadsheetId} onChange={(e) => setSpreadsheetId(e.target.value)} />
                  </label>
                  <label>
                    Service Account JSON
                    <textarea
                      value={serviceAccountJson}
                      onChange={(e) => setServiceAccountJson(e.target.value)}
                      rows={4}
                    />
                  </label>
                </>
              )}
            </div>
          )}

          {currentStep === "review" && (
            <div className="onboarding-step-grid">
              <p>
                Review complete. Click <strong>Finish setup</strong> to activate your selected plugin scope and enter the dashboard.
              </p>
              <p>
                Scope: <strong>{pluginScope || "not selected"}</strong>
              </p>
            </div>
          )}

          {error ? <p className="auth-error">{error}</p> : null}

          <div className="onboarding-actions">
            <button
              type="button"
              onClick={onBack}
              disabled={currentStepIndex === 0 || submitting}
              className="onboarding-btn-secondary"
            >
              Back
            </button>
            <button type="button" onClick={() => void onNext()} disabled={submitting} className="onboarding-btn-primary">
              {currentStep === "review" ? (submitting ? "Finishing..." : "Finish setup") : submitting ? "Saving..." : "Save and continue"}
            </button>
          </div>
        </article>
      </div>
    </section>
  );
}
