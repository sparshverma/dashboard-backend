"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { API_BASE, ensureSessionProfile, fetchWithAuth } from "../lib/auth";
import { parseSalesFile } from "../lib/parse-sales-file";
import { CustomSelect } from "./CustomSelect";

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

type DropdownOption = {
  value: string;
  label: string;
  description?: string;
};

const SALES_SOURCE_OPTIONS: DropdownOption[] = [
  {
    value: "salesforce",
    label: "Salesforce",
    description: "Connect your Salesforce CRM account via OAuth.",
  },
  {
    value: "hubspot",
    label: "HubSpot",
    description: "Connect your HubSpot CRM account via OAuth.",
  },
  {
    value: "csv-excel",
    label: "CSV / Excel",
    description: "Use this when sales records are imported from a CSV or spreadsheet export.",
  },
  {
    value: "webhook",
    label: "Webhook",
    description: "Use this when sales records are pushed from another system in real time.",
  },
  {
    value: "google-sheets",
    label: "Google Sheets",
    description: "Use this when sales records should stay linked to a live Google Sheet.",
  },
];

function GlassDropdown({
  label,
  helperText,
  value,
  options,
  placeholder,
  onChange,
}: {
  label: string;
  helperText?: string;
  value: string;
  options: DropdownOption[];
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [upwards, setUpwards] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handlePointerDown(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  useEffect(() => {
    if (open && rootRef.current) {
      const rect = rootRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      
      if (spaceBelow < 320 && spaceAbove > 320) {
        setUpwards(true);
      } else {
        setUpwards(false);
      }
    }
  }, [open]);

  const selected = options.find((option) => option.value === value);

  return (
    <div className="glass-dropdown-field" ref={rootRef}>
      <div className="glass-dropdown-label-row">
        <span className="glass-dropdown-label">{label}</span>
        {helperText ? <span className="onboarding-field-help">{helperText}</span> : null}
      </div>

      <button
        type="button"
        className={`glass-dropdown-trigger ${open ? (upwards ? "open-upwards" : "open") : ""}`}
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="listbox"
      >
        <span>{selected?.label || placeholder || "Select an option"}</span>
        <span className="glass-dropdown-caret" aria-hidden="true">
          ▾
        </span>
      </button>

      {open ? (
        <div className={`glass-dropdown-menu ${upwards ? "upwards" : ""}`} role="listbox" aria-label={label}>
          {options.map((option) => {
            const isSelected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                className={`glass-dropdown-option ${isSelected ? "selected" : ""}`}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                role="option"
                aria-selected={isSelected}
              >
                <span className="glass-dropdown-option-title">{option.label}</span>
                {option.description ? <span className="glass-dropdown-option-description">{option.description}</span> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function PluginScopeChoice({
  title,
  value,
  selected,
  description,
  details,
  onSelect,
}: {
  title: string;
  value: PluginScope;
  selected: boolean;
  description: string;
  details: string;
  onSelect: (value: PluginScope) => void;
}) {
  return (
    <button
      type="button"
      className={`onboarding-scope-card ${selected ? "selected" : ""}`}
      onClick={() => onSelect(value)}
    >
      <div className="onboarding-scope-card-heading">
        <span className="onboarding-scope-card-title">{title}</span>
        <span className="onboarding-scope-card-description">{description}</span>
      </div>
      <div className="onboarding-scope-card-details">
        <p>{details}</p>
      </div>
    </button>
  );
}

const VALUE_ESTIMATE_MAP: Record<string, number> = {
  low: 1000,
  mid: 5000,
  high: 15000,
};

function valueEstimateTier(value: unknown): string {
  const numericValue = typeof value === "number" ? value : Number(value);
  if (Number.isNaN(numericValue)) {
    const textValue = String(value || "").toLowerCase();
    if (textValue === "low" || textValue === "mid" || textValue === "high") {
      return textValue;
    }
    return "mid";
  }

  if (numericValue <= VALUE_ESTIMATE_MAP.low) return "low";
  if (numericValue <= VALUE_ESTIMATE_MAP.mid) return "mid";
  return "high";
}

function normalizeHiringSyncMode(value: unknown): string {
  const text = String(value || "").toLowerCase();
  if (text === "google-sheets" || text === "upload" || text === "csv-link" || text === "webhook") {
    return text;
  }
  return "upload";
}

function normalizeSalesSource(value: unknown): string {
  const text = String(value || "").toLowerCase();
  if (text === "csv") {
    return "csv-excel";
  }
  if (text === "crm") {
    return "salesforce";
  }
  if (
    text === "salesforce" ||
    text === "hubspot" ||
    text === "csv-excel" ||
    text === "webhook" ||
    text === "google-sheets"
  ) {
    return text;
  }
  return "salesforce";
}

const TIMEZONE_SOURCE =
  typeof Intl.supportedValuesOf === "function"
    ? Intl.supportedValuesOf("timeZone")
    : ["UTC"];

const TIMEZONE_OPTIONS = Array.from(new Set(["UTC", ...TIMEZONE_SOURCE])).map((zone) => ({
  value: zone,
  label: zone,
}));

function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return { firstName: "", lastName: "" };
  }

  if (parts.length === 1) {
    return { firstName: parts[0], lastName: "" };
  }

  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(" "),
  };
}

export function OnboardingWizard() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completionPhase, setCompletionPhase] = useState<"idle" | "launching" | "success">("idle");
  const [progressPct, setProgressPct] = useState(0);

  const [pluginScope, setPluginScope] = useState<PluginScope | null>(null);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);

  const [organizationName, setOrganizationName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");

  const [displayName, setDisplayName] = useState("");
  const [location, setLocation] = useState("");
  const [timezone, setTimezone] = useState("");
  const [dedupKey, setDedupKey] = useState("externalId");

  const [salesSource, setSalesSource] = useState("salesforce");
  const [salesExternalId, setSalesExternalId] = useState("");
  const [salesGoogleSheetsLink, setSalesGoogleSheetsLink] = useState("");
  const [salesValueEstimate, setSalesValueEstimate] = useState("mid");
  const [salesStatus, setSalesStatus] = useState("new");
  const [salesUploadFile, setSalesUploadFile] = useState<File | null>(null);

  const [tenantId, setTenantId] = useState<string | undefined>(undefined);
  const [crmConnected, setCrmConnected] = useState(false);
  const [checkingConnection, setCheckingConnection] = useState(false);
  const [crmStatus, setCrmStatus] = useState<Record<string, boolean>>({
    salesforce: false,
    hubspot: false,
  });
  const [disconnecting, setDisconnecting] = useState<string | null>(null);

  async function handleDisconnectCrm(provider: string) {
    if (!tenantId) return;
    if (!window.confirm(`Are you sure you want to disconnect ${provider === "salesforce" ? "Salesforce" : "HubSpot"}? This will permanently delete all synchronized leads and records.`)) {
      return;
    }

    setDisconnecting(provider);
    try {
      const res = await fetchWithAuth(`${API_BASE}/integrations/disconnect?tenantId=${tenantId}&provider=${provider}`, {
        method: "DELETE",
      }, tenantId);

      if (!res.ok) {
        throw new Error(`Failed to disconnect ${provider}`);
      }

      setCrmStatus((current) => ({
        ...current,
        [provider]: false,
      }));
      if (salesSource === provider) {
        setCrmConnected(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Disconnect failed");
    } finally {
      setDisconnecting(null);
    }
  }

  const searchParams = useSearchParams();
  const querySyncSource = searchParams.get("syncSource");
  const queryStatus = searchParams.get("status");
  const queryMessage = searchParams.get("message");

  const [hiringSource, setHiringSource] = useState("google-form");
  const [hiringExternalId, setHiringExternalId] = useState("");
  const [hiringStage, setHiringStage] = useState("applied");
  const [hiringSyncMode, setHiringSyncMode] = useState("upload");
  const [hiringUploadFile, setHiringUploadFile] = useState<File | null>(null);
  const [hiringGoogleSheetsLink, setHiringGoogleSheetsLink] = useState("");
  const [hiringCsvLink, setHiringCsvLink] = useState("");

  const steps = useMemo(() => flowForScope(pluginScope), [pluginScope]);
  const currentStep = steps[currentStepIndex] || "plugin-selection";

  useEffect(() => {
    if (querySyncSource && queryStatus && tenantId) {
      if (queryStatus === "success") {
        setSalesSource(querySyncSource || "salesforce");
        
        // Start sync loading animation
        setCompletionPhase("launching");
        setProgressPct(10);
        
        fetchWithAuth(`${API_BASE}/plugins/analytics/refresh/sales`, { method: "POST" }, tenantId)
          .then((res) => {
            if (!res.ok) throw new Error("Initial sales sync failed");
            setProgressPct(100);
            setCompletionPhase("success");
            setCrmConnected(true);
            setCrmStatus((prev) => ({ ...prev, [querySyncSource]: true }));
          })
          .catch((err) => {
            setError(err instanceof Error ? err.message : "Sales sync failed");
            setCompletionPhase("idle");
          })
          .finally(() => {
            setTimeout(() => {
              setCompletionPhase("idle");
              setProgressPct(0);
            }, 1000);
            const cleanUrl = window.location.pathname;
            window.history.replaceState({}, document.title, cleanUrl);
          });
      } else if (queryStatus === "error") {
        setSalesSource(querySyncSource || "salesforce");
        setError(queryMessage || `Failed to connect ${querySyncSource || "provider"}`);
        const cleanUrl = window.location.pathname;
        window.history.replaceState({}, document.title, cleanUrl);
      }
    }
  }, [querySyncSource, queryStatus, queryMessage, tenantId]);

  useEffect(() => {
    if (!tenantId) return;

    setCheckingConnection(true);
    Promise.all([
      fetchWithAuth(`${API_BASE}/integrations/status?tenantId=${tenantId}&provider=salesforce`, {}, tenantId)
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      fetchWithAuth(`${API_BASE}/integrations/status?tenantId=${tenantId}&provider=hubspot`, {}, tenantId)
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ])
      .then(([sfData, hsData]) => {
        const statuses = {
          salesforce: !!sfData?.connected,
          hubspot: !!hsData?.connected,
        };
        setCrmStatus(statuses);
        setCrmConnected(salesSource === "salesforce" ? statuses.salesforce : salesSource === "hubspot" ? statuses.hubspot : false);
      })
      .catch((err) => {
        console.error("[ConnectionCheck]", err);
      })
      .finally(() => {
        setCheckingConnection(false);
      });
  }, [salesSource, tenantId]);

  useEffect(() => {
    if (completionPhase !== "launching") return;
    setProgressPct(0);
    const schedule: Array<[number, number]> = [
      [120,  22],
      [480,  45],
      [900,  63],
      [1400, 80],
      [1900, 88],
    ];
    const timers = schedule.map(([delay, pct]) =>
      setTimeout(() => setProgressPct(pct), delay),
    );
    return () => timers.forEach(clearTimeout);
  }, [completionPhase]);

  useEffect(() => {
    let cancelled = false;

    async function loadStatus() {
      setError(null);

      const session = await ensureSessionProfile();
      const tId = session?.tenantId;
      if (!tId) {
        setError("Unable to determine your tenant. Please sign in again.");
        setLoading(false);
        router.replace("/");
        return;
      }
      setTenantId(tId);
      const tenantId = tId;

      try {
        const res = await fetchWithAuth(`${API_BASE}/onboarding/status`, {}, tenantId);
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
          
          // Resume at the correct step
          const stepsForScope = flowForScope(data.pluginScope);
          const resumeIndex = stepsForScope.indexOf(data.currentStep as StepKey);
          if (resumeIndex !== -1) {
            setCurrentStepIndex(resumeIndex);
          }
        }

        const payloadByStep = new Map(data.steps.map((s) => [s.stepKey, s.payload]));

        const workspacePayload = payloadByStep.get("common-workspace");
        if (workspacePayload) {
          setOrganizationName(String(workspacePayload.organizationName || ""));
          setFirstName(String(workspacePayload.firstName || ""));
          setLastName(String(workspacePayload.lastName || ""));

          setDisplayName(String(workspacePayload.displayName || ""));
          setLocation(String(workspacePayload.location || ""));
          setTimezone(String(workspacePayload.timezone || ""));
        } else if (session?.fullName) {
          const parsedName = splitFullName(session.fullName);
          setFirstName(parsedName.firstName);
          setLastName(parsedName.lastName);
        }

        const crmPayload = payloadByStep.get("common-crm");
        if (crmPayload) {
          setDedupKey(String(crmPayload.dedupKey || "externalId"));
        }

        const salesPayload = payloadByStep.get("sales-required");
        if (salesPayload) {
          setSalesSource(normalizeSalesSource(salesPayload.source));
          setSalesExternalId(String(salesPayload.externalId || ""));
          setSalesGoogleSheetsLink(String(salesPayload.googleSheetsLink || ""));
          setSalesValueEstimate(valueEstimateTier(salesPayload.valueEstimate));
          setSalesStatus(String(salesPayload.status || "new"));
        }

        const hiringPayload = payloadByStep.get("hiring-required");
        if (hiringPayload) {
          setHiringSource(String(hiringPayload.source || "google-form"));
          setHiringExternalId(String(hiringPayload.externalId || ""));
          setHiringStage(String(hiringPayload.stage || "applied"));
          setHiringSyncMode(normalizeHiringSyncMode(hiringPayload.syncMode));
          setHiringGoogleSheetsLink(String(hiringPayload.googleSheetsLink || ""));
          setHiringCsvLink(String(hiringPayload.csvLink || ""));
        }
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
      if (!firstName.trim()) return "First name is required.";
      if (!lastName.trim()) return "Last name is required.";
      if (!displayName.trim()) return "Display name is required.";
      if (!location.trim()) return "Location is required.";
      if (!timezone.trim()) return "Timezone is required.";
    }

    if (step === "common-crm") {
      if (!dedupKey.trim()) return "Choose how to identify duplicate records.";
    }

    if (step === "sales-required") {
      if (!salesSource.trim()) {
        return "Sales source is required.";
      }
      const activeCrm = crmStatus.salesforce ? "salesforce" : crmStatus.hubspot ? "hubspot" : null;
      if (activeCrm && salesSource !== activeCrm) {
        return `Please disconnect ${activeCrm === "salesforce" ? "Salesforce" : "HubSpot"} first before switching to another sales source.`;
      }
      if ((salesSource === "salesforce" || salesSource === "hubspot") && !crmConnected) {
        return `Please connect your ${salesSource === "salesforce" ? "Salesforce" : "HubSpot"} account to continue.`;
      }
      if ((salesSource === "crm" || salesSource === "webhook") && !salesExternalId.trim()) {
        return "Sales source external ID is required.";
      }
      if (salesSource === "csv-excel" && !salesUploadFile) {
        return "Upload a CSV or Excel file to continue.";
      }
      if (salesSource === "google-sheets" && !salesGoogleSheetsLink.trim()) {
        return "Paste your Google Sheets link to continue.";
      }
    }

    if (step === "hiring-required") {
      if (!hiringSource.trim()) {
        return "Hiring source is required.";
      }
      
      if (hiringSource === "google-form" && !hiringExternalId.trim()) return "Google Form link not found";
      if (hiringSource === "workday" && !hiringExternalId.trim()) return "Workday link or ID not found";
      if (hiringSource === "greenhouse" && !hiringExternalId.trim()) return "Greenhouse ID not found";
      if (hiringSource === "csv-excel" && !hiringUploadFile && !hiringCsvLink.trim()) return "CSV link or file not found";
      if (hiringSource === "google-sheets" && !hiringGoogleSheetsLink.trim()) return "Google Sheets link not found";

      if (!["applied", "screening", "interview", "offer", "hired", "rejected"].includes(hiringStage)) {
        return "Hiring stage is invalid.";
      }
    }

    return null;
  }

  async function ingestSalesLeads(file: File, tenantId: string): Promise<number> {
    const { leads } = await parseSalesFile(file);

    if (leads.length === 0) {
      throw new Error(
        "No valid sales records found in the uploaded file. Check that it has columns like Company, Value, and Status.",
      );
    }

    const res = await fetchWithAuth(
      `${API_BASE}/sales/ingest`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leads }),
      },
      tenantId,
    );

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { message?: string } | null;
      throw new Error(body?.message || `Sales data ingestion failed (${res.status})`);
    }

    return leads.length;
  }

  async function saveStep(step: StepKey, tenantId: string) {

    if (step === "plugin-selection") {
      if (!pluginScope) throw new Error("Plugin scope is required");

      const res = await fetchWithAuth(
        `${API_BASE}/onboarding/start`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pluginScope }),
        },
        tenantId,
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
      payload = {
        organizationName: organizationName.trim(),
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        displayName: displayName.trim(),
        location: location.trim(),
        timezone: timezone.trim(),
      };
    } else if (step === "common-crm") {
      payload = { dedupKey: dedupKey.trim() };
    } else if (step === "sales-required") {
      payload = {
        source: salesSource.trim(),
        externalId: (salesSource === "salesforce" || salesSource === "hubspot") ? salesSource : (salesSource === "crm" || salesSource === "webhook") ? salesExternalId.trim() : `import_${Date.now()}`,
        companyName: organizationName.trim(),
        valueEstimate: VALUE_ESTIMATE_MAP[salesValueEstimate] ?? VALUE_ESTIMATE_MAP.mid,
        status: salesStatus,
        googleSheetsLink: salesSource === "google-sheets" ? salesGoogleSheetsLink.trim() : "",
        uploadFileName: (salesSource === "csv-excel" && salesUploadFile) ? salesUploadFile.name : "",
        uploadFileType: (salesSource === "csv-excel" && salesUploadFile) ? salesUploadFile.type : "",
        uploadFileSize: (salesSource === "csv-excel" && salesUploadFile) ? salesUploadFile.size : 0,
      };
    } else if (step === "hiring-required") {
      payload = {
        source: hiringSource.trim(),
        externalId: (hiringSource === "csv-excel" || hiringSource === "google-sheets") ? `import_${Date.now()}` : hiringExternalId.trim(),
        stage: hiringStage,
        syncMode: hiringSource === "csv-excel" ? (hiringCsvLink.trim() ? "csv-link" : "upload") : hiringSource === "google-sheets" ? "google-sheets" : "webhook",
        uploadFileName: hiringSource === "csv-excel" && hiringUploadFile ? hiringUploadFile.name : "",
        uploadFileType: hiringSource === "csv-excel" && hiringUploadFile ? hiringUploadFile.type : "",
        uploadFileSize: hiringSource === "csv-excel" && hiringUploadFile ? hiringUploadFile.size : 0,
        googleSheetsLink: hiringSource === "google-sheets" ? hiringGoogleSheetsLink.trim() : "",
        csvLink: hiringSource === "csv-excel" ? hiringCsvLink.trim() : "",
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
      tenantId,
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

    const session = await ensureSessionProfile();
    const tenantId = session?.tenantId;
    if (!tenantId) {
      setError("Unable to determine your tenant. Please sign in again.");
      return;
    }

    const validationError = validateCurrentStep(currentStep);
    if (validationError) {
      setError(validationError);
      return;
    }

    if (currentStep === "review") {
      setCompletionPhase("launching");
      setSubmitting(true);
      try {
        await saveStep(currentStep, tenantId);
        const completeRes = await fetchWithAuth(
          `${API_BASE}/onboarding/complete`,
          { method: "POST" },
          tenantId,
        );
        if (!completeRes.ok) throw new Error("Failed to complete onboarding");
        setProgressPct(100);
        setCompletionPhase("success");
        await new Promise((r) => setTimeout(r, 1400));
        router.replace("/");
        return;
      } catch (e) {
        setCompletionPhase("idle");
        setProgressPct(0);
        setError((e as Error).message);
        setSubmitting(false);
        return;
      }
    }

    setSubmitting(true);
    try {
      if (currentStep === "sales-required") {
        setCompletionPhase("launching");
        setProgressPct(10);
        await saveStep(currentStep, tenantId);
        setProgressPct(40);
        const refreshRes = await fetchWithAuth(`${API_BASE}/plugins/analytics/refresh/sales`, { method: "POST" }, tenantId);
        if (!refreshRes.ok) throw new Error("Failed to sync sales data");
        setProgressPct(100);
        setCompletionPhase("success");
        await new Promise((r) => setTimeout(r, 1000));
      } else if (currentStep === "hiring-required") {
        setCompletionPhase("launching");
        setProgressPct(10);
        await saveStep(currentStep, tenantId);
        setProgressPct(40);
        const refreshRes = await fetchWithAuth(`${API_BASE}/plugins/analytics/refresh/hiring`, { method: "POST" }, tenantId);
        if (!refreshRes.ok) throw new Error("Failed to sync hiring data");
        setProgressPct(100);
        setCompletionPhase("success");
        await new Promise((r) => setTimeout(r, 1000));
      } else {
        await saveStep(currentStep, tenantId);
      }

      setCurrentStepIndex((idx) => Math.min(idx + 1, steps.length - 1));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCompletionPhase("idle");
      setProgressPct(0);
      setSubmitting(false);
    }
  }

  function onBack() {
    setError(null);
    setCurrentStepIndex((idx) => Math.max(idx - 1, 0));
  }

  function onHiringUploadChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] || null;
    setHiringUploadFile(file);
  }

  function onSalesUploadChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] || null;
    setSalesUploadFile(file);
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
        <h1>Setup your <i>workspace</i></h1>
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
            <div className="onboarding-step-panel">
              <div className="onboarding-step-heading">
                <h2>Choose your plugin scope</h2>
                <p>Select the workflow your workspace needs. The selected card expands to explain what we will ask next.</p>
              </div>

              <div className="onboarding-scope-grid">
                <PluginScopeChoice
                  title="Sales only"
                  value="sales"
                  selected={pluginScope === "sales"}
                  description="For pipeline tracking and CRM ingestion."
                  details="We will ask for the sales source, a duplicate key, a rough value tier, and status defaults."
                  onSelect={setPluginScope}
                />
                <PluginScopeChoice
                  title="Hiring only"
                  value="hiring"
                  selected={pluginScope === "hiring"}
                  description="For applicant intake and hiring workflows."
                  details="We will ask how hiring data arrives, the source IDs, and whether you upload files or connect Google Sheets."
                  onSelect={setPluginScope}
                />
                <PluginScopeChoice
                  title="Sales + Hiring"
                  value="both"
                  selected={pluginScope === "both"}
                  description="Use both workflows inside the same workspace."
                  details="You will see both sales and hiring sections so we can prepare ingestion for both sides of the business."
                  onSelect={setPluginScope}
                />
              </div>
            </div>
          )}

          {currentStep === "common-workspace" && (
            <div className="onboarding-step-panel">
              <div className="onboarding-step-heading">
                <h2>Workspace details</h2>
                <p>Tell us the workspace name, identity details, and the timezone your team uses day to day.</p>
              </div>

              <div className="onboarding-step-grid">
                <label className="onboarding-field">
                  <span className="onboarding-field-label">Organization name</span>
                  <span className="onboarding-field-help">Use the main workspace or company name that your team recognizes.</span>
                  <input value={organizationName} onChange={(e) => setOrganizationName(e.target.value)} />
                </label>

                <label className="onboarding-field">
                  <span className="onboarding-field-label">Display name</span>
                  <span className="onboarding-field-help">This is the handle or name shown publicly inside ZitBoard.</span>
                  <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
                </label>

                <label className="onboarding-field">
                  <span className="onboarding-field-label">First name</span>
                  <span className="onboarding-field-help">Used for workspace owner identity and activity attribution.</span>
                  <input value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                </label>

                <label className="onboarding-field">
                  <span className="onboarding-field-label">Last name</span>
                  <span className="onboarding-field-help">Used together with first name in user and workspace records.</span>
                  <input value={lastName} onChange={(e) => setLastName(e.target.value)} />
                </label>

                <label className="onboarding-field">
                  <span className="onboarding-field-label">Location</span>
                  <span className="onboarding-field-help">Add the city or region you want shown on your profile.</span>
                  <input value={location} onChange={(e) => setLocation(e.target.value)} />
                </label>

                <GlassDropdown
                  label="Timezone"
                  helperText="Pick the timezone where most of the team works."
                  value={timezone}
                  options={TIMEZONE_OPTIONS}
                  placeholder="Choose a timezone"
                  onChange={setTimezone}
                />
              </div>
            </div>
          )}

          {currentStep === "common-crm" && (
            <div className="onboarding-step-panel">
              <div className="onboarding-step-heading">
                <h2>Duplicate matching</h2>
                <p>Choose the field we should use when checking if a record already exists in your workspace.</p>
              </div>

              <GlassDropdown
                label="How should we match duplicates?"
                helperText="This tells us which field should identify the same record across imports."
                value={dedupKey}
                options={[
                  {
                    value: "externalId",
                    label: "External ID",
                    description: "Use the unique identifier from the source system.",
                  },
                  {
                    value: "email",
                    label: "Email",
                    description: "Use email when that is the most reliable unique field.",
                  },
                ]}
                placeholder="Choose a matching key"
                onChange={setDedupKey}
              />
            </div>
          )}

          {currentStep === "sales-required" && (
            <div className="onboarding-step-panel">
              <div className="onboarding-step-heading">
                <h2>Sales data details</h2>
                <p>We only need the essentials to prepare the sales pipeline.</p>
              </div>

              <div className="onboarding-step-grid">
                <CustomSelect
                  label="Sales source"
                  helperText="Choose where the sales records will come from."
                  value={salesSource}
                  options={SALES_SOURCE_OPTIONS}
                  placeholder="Choose a source"
                  onChange={(value) => {
                    const hasGoogleSheets = !!salesGoogleSheetsLink.trim();
                    if ((value === "salesforce" || value === "hubspot") && hasGoogleSheets) {
                      setError(`As soon as you connect to ${value === "salesforce" ? "Salesforce" : "HubSpot"}, your data from the Google Sheets or anything else is going to be deleted from the database.`);
                    }
                    setSalesSource(value);
                    if (value !== "google-sheets") {
                      setSalesGoogleSheetsLink("");
                    }
                    if (value !== "csv-excel") {
                      setSalesUploadFile(null);
                    }
                  }}
                />

                {(crmStatus.salesforce || crmStatus.hubspot) && salesSource !== (crmStatus.salesforce ? "salesforce" : "hubspot") && (
                  <div className="crm-connect-status" style={{
                    gridColumn: "1 / -1",
                    padding: "0.75rem 1rem",
                    borderRadius: "8px",
                    backgroundColor: "rgba(239, 68, 68, 0.05)",
                    border: "1px solid rgba(239, 68, 68, 0.2)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "1rem",
                    boxSizing: "border-box",
                  }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#EF4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>
                        <line x1="12" y1="9" x2="12" y2="13"/>
                        <line x1="12" y1="17" x2="12" y2="17.01"/>
                      </svg>
                      <span style={{ fontSize: "0.85rem", color: "#EF4444", fontWeight: 500 }}>
                        Active connection: {crmStatus.salesforce ? "Salesforce" : "HubSpot"}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={disconnecting !== null}
                      onClick={() => handleDisconnectCrm(crmStatus.salesforce ? "salesforce" : "hubspot")}
                      className="onboarding-btn-secondary"
                      style={{
                        padding: "0.3rem 0.6rem",
                        borderRadius: "4px",
                        border: "1px solid #EF4444",
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        cursor: "pointer",
                        backgroundColor: "transparent",
                        color: "#EF4444",
                      }}
                    >
                      Disconnect {crmStatus.salesforce ? "Salesforce" : "HubSpot"}
                    </button>
                  </div>
                )}

                {(salesSource === "salesforce" || salesSource === "hubspot") && (
                  <div className="onboarding-field onboarding-crm-connect-field" style={{ gridColumn: "1 / -1" }}>
                    <span className="onboarding-field-label">
                      {salesSource === "salesforce" ? "Salesforce connection" : "HubSpot connection"}
                    </span>
                    <span className="onboarding-field-help">
                      {salesSource === "salesforce" 
                        ? "Connect your Salesforce CRM to automatically sync your opportunities and leads." 
                        : "Connect your HubSpot CRM to automatically sync your deals and contacts."}
                    </span>
                    
                    <div style={{ marginTop: "1rem" }}>
                      {checkingConnection ? (
                        <div className="crm-connect-status checking" style={{ color: "#9CA3AF" }}>
                          <span>⏳ Checking connection status...</span>
                        </div>
                      ) : crmConnected ? (
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem" }}>
                          <div className="crm-connect-status connected" style={{ display: "flex", alignItems: "center", gap: "0.5rem", color: "#10B981", fontWeight: 600 }}>
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                              <polyline points="22 4 12 14.01 9 11.01" />
                            </svg>
                            <span>Connected to {salesSource === "salesforce" ? "Salesforce" : "HubSpot"}</span>
                          </div>
                          <button
                            type="button"
                            disabled={disconnecting !== null}
                            onClick={() => handleDisconnectCrm(salesSource)}
                            className="onboarding-btn-secondary"
                            style={{
                              padding: "0.4rem 0.8rem",
                              borderRadius: "6px",
                              border: "1px solid #EF4444",
                              fontSize: "0.8rem",
                              fontWeight: 600,
                              cursor: "pointer",
                              backgroundColor: "transparent",
                              color: "#EF4444",
                            }}
                          >
                            {disconnecting === salesSource ? "Disconnecting..." : "Disconnect"}
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                          <button
                            type="button"
                            disabled={
                              (salesSource === "salesforce" && crmStatus.hubspot) ||
                              (salesSource === "hubspot" && crmStatus.salesforce)
                            }
                            onClick={() => {
                              if (!tenantId) return;
                              const hasGoogleSheets = !!salesGoogleSheetsLink.trim();
                              if (hasGoogleSheets) {
                                const providerName = salesSource === "salesforce" ? "Salesforce" : "HubSpot";
                                const confirmed = window.confirm(
                                  `As soon as you connect to ${providerName}, your data from the Google Sheets or anything else is going to be deleted from the database. Do you want to proceed?`
                                );
                                if (!confirmed) return;
                              }
                              window.location.href = `${API_BASE}/integrations/${salesSource}/authorize?tenantId=${tenantId}&redirectPath=/onboarding/setup`;
                            }}
                            className="onboarding-btn-primary crm-connect-btn"
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "0.5rem",
                              padding: "0.75rem 1.5rem",
                              borderRadius: "0.5rem",
                              border: "none",
                              cursor: "pointer",
                              fontWeight: 600,
                              backgroundColor: (
                                (salesSource === "salesforce" && crmStatus.hubspot) ||
                                (salesSource === "hubspot" && crmStatus.salesforce)
                              ) ? "#4B5563" : (salesSource === "salesforce" ? "#00A1E0" : "#FF7A59"),
                              color: "#FFFFFF",
                              boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
                              transition: "all 0.2s ease",
                              opacity: (
                                (salesSource === "salesforce" && crmStatus.hubspot) ||
                                (salesSource === "hubspot" && crmStatus.salesforce)
                              ) ? 0.5 : 1,
                            }}
                          >
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M15 3h6v6M10 14L21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                            </svg>
                            Connect {salesSource === "salesforce" ? "Salesforce" : "HubSpot"}
                          </button>
                          {salesSource === "salesforce" && crmStatus.hubspot && (
                            <span style={{ color: "#EF4444", fontSize: "0.75rem", marginTop: "0.4rem" }}>
                              Disconnect HubSpot first.
                            </span>
                          )}
                          {salesSource === "hubspot" && crmStatus.salesforce && (
                            <span style={{ color: "#EF4444", fontSize: "0.75rem", marginTop: "0.4rem" }}>
                              Disconnect Salesforce first.
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {(salesSource === "crm" || salesSource === "webhook") && (
                  <label className="onboarding-field">
                    <span className="onboarding-field-label">Source record ID</span>
                    <span className="onboarding-field-help">The stable identifier for each individual sale or lead from that source.</span>
                    <input
                      disabled={crmStatus.salesforce || crmStatus.hubspot}
                      value={salesExternalId}
                      onChange={(e) => setSalesExternalId(e.target.value)}
                      style={{
                        opacity: (crmStatus.salesforce || crmStatus.hubspot) ? 0.5 : 1,
                        cursor: (crmStatus.salesforce || crmStatus.hubspot) ? "not-allowed" : "text",
                      }}
                    />
                    {(crmStatus.salesforce || crmStatus.hubspot) && (
                      <span style={{ color: "#EF4444", fontSize: "0.75rem", marginTop: "0.4rem", display: "block" }}>
                        Disconnect {crmStatus.salesforce ? "Salesforce" : "HubSpot"} first to edit configuration.
                      </span>
                    )}
                  </label>
                )}

                {salesSource === "csv-excel" && (
                  <label className="onboarding-field onboarding-upload-field">
                    <span className="onboarding-field-label">Upload CSV or Excel file</span>
                    <span className="onboarding-field-help">We accept CSV, XLS, and XLSX files only.</span>
                    <input type="file" accept=".csv,.xls,.xlsx" onChange={onSalesUploadChange} />
                    {salesUploadFile ? (
                      <span className="onboarding-upload-name">Selected: {salesUploadFile.name}</span>
                    ) : null}
                  </label>
                )}

                {salesSource === "google-sheets" && (
                  <label className="onboarding-field">
                    <span className="onboarding-field-label">Google Sheets link</span>
                    <span className="onboarding-field-help">Paste the shareable link to the live sheet you want the dashboard to read.</span>
                    <input
                      type="url"
                      disabled={crmStatus.salesforce || crmStatus.hubspot}
                      value={salesGoogleSheetsLink}
                      onChange={(e) => setSalesGoogleSheetsLink(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/..."
                      style={{
                        opacity: (crmStatus.salesforce || crmStatus.hubspot) ? 0.5 : 1,
                        cursor: (crmStatus.salesforce || crmStatus.hubspot) ? "not-allowed" : "text",
                      }}
                    />
                    {(crmStatus.salesforce || crmStatus.hubspot) && (
                      <span style={{ color: "#EF4444", fontSize: "0.75rem", marginTop: "0.4rem", display: "block" }}>
                        Disconnect {crmStatus.salesforce ? "Salesforce" : "HubSpot"} first to edit Google Sheets configuration.
                      </span>
                    )}
                  </label>
                )}
              </div>
            </div>
          )}

          {currentStep === "hiring-required" && (
            <div className="onboarding-step-panel">
              <div className="onboarding-step-heading">
                <h2>Hiring data details</h2>
                <p>Tell us where the hiring data comes from and how you want it delivered.</p>
              </div>

              <div className="onboarding-step-grid">
                <CustomSelect
                  label="Hiring source"
                  helperText="Choose where the applicant records will come from."
                  value={hiringSource}
                  options={[
                    { value: "google-form", label: "Google Form", description: "Import applicants from Google Forms via webhook." },
                    { value: "workday", label: "Workday", description: "Sync applicants from Workday." },
                    { value: "greenhouse", label: "Greenhouse", description: "Connect with Greenhouse ATS." },
                    { value: "google-sheets", label: "Google Sheets", description: "Read applicants from a live Google Sheet." },
                    { value: "csv-excel", label: "CSV or Excel file", description: "Upload an existing exported applicant list." }
                  ]}
                  placeholder="Choose a source"
                  onChange={(value) => {
                    setHiringSource(value);
                    if (value === "google-sheets" || value === "csv-excel") {
                      setHiringSyncMode(value === "google-sheets" ? "google-sheets" : "upload");
                    } else {
                      setHiringSyncMode("webhook"); // Or default
                    }
                  }}
                />

                {hiringSource === "google-form" && (
                  <label className="onboarding-field">
                    <span className="onboarding-field-label">Google Form link</span>
                    <span className="onboarding-field-help">The link to your published Google Form.</span>
                    <input type="url" value={hiringExternalId} onChange={(e) => setHiringExternalId(e.target.value)} placeholder="https://docs.google.com/forms/..." />
                  </label>
                )}

                {hiringSource === "workday" && (
                  <label className="onboarding-field">
                    <span className="onboarding-field-label">Workday link or ID</span>
                    <span className="onboarding-field-help">Your Workday tenant endpoint or integration ID.</span>
                    <input value={hiringExternalId} onChange={(e) => setHiringExternalId(e.target.value)} />
                  </label>
                )}

                {hiringSource === "greenhouse" && (
                  <label className="onboarding-field">
                    <span className="onboarding-field-label">Greenhouse ID</span>
                    <span className="onboarding-field-help">Your Greenhouse job board or integration ID.</span>
                    <input value={hiringExternalId} onChange={(e) => setHiringExternalId(e.target.value)} />
                  </label>
                )}

                {hiringSource === "csv-excel" && (
                  <>
                    <label className="onboarding-field">
                      <span className="onboarding-field-label">Link for CSV file</span>
                      <span className="onboarding-field-help">Paste a remote URL to download the CSV.</span>
                      <input type="url" value={hiringCsvLink} onChange={(e) => setHiringCsvLink(e.target.value)} placeholder="https://example.com/data.csv" />
                    </label>
                    <div className="onboarding-field-or" style={{ margin: "1rem 0", textAlign: "center", fontWeight: "bold", opacity: 0.5 }}>OR</div>
                    <label className="onboarding-field onboarding-upload-field">
                      <span className="onboarding-field-label">Upload CSV or Excel file</span>
                      <span className="onboarding-field-help">We accept CSV, XLS, and XLSX files only.</span>
                      <input type="file" accept=".csv,.xls,.xlsx" onChange={onHiringUploadChange} />
                      {hiringUploadFile ? (
                        <span className="onboarding-upload-name">Selected: {hiringUploadFile.name}</span>
                      ) : null}
                    </label>
                  </>
                )}

                {hiringSource === "google-sheets" && (
                  <label className="onboarding-field">
                    <span className="onboarding-field-label">Google Sheets link</span>
                    <span className="onboarding-field-help">Paste the shareable link to the sheet you want us to read.</span>
                    <input
                      type="url"
                      value={hiringGoogleSheetsLink}
                      onChange={(e) => setHiringGoogleSheetsLink(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/..."
                    />
                  </label>
                )}

                <GlassDropdown
                  label="Stage"
                  helperText="How far along should new applicants start in the pipeline?"
                  value={hiringStage}
                  options={[
                    { value: "applied", label: "Applied", description: "A new application has just arrived." },
                    { value: "screening", label: "Screening", description: "The team is filtering the applicant list." },
                    { value: "interview", label: "Interview", description: "The candidate is already in interview rounds." },
                    { value: "offer", label: "Offer", description: "The candidate is at the offer stage." },
                    { value: "hired", label: "Hired", description: "The candidate has already been hired." },
                    { value: "rejected", label: "Rejected", description: "The candidate is no longer active." },
                  ]}
                  placeholder="Choose a stage"
                  onChange={setHiringStage}
                />
              </div>
            </div>
          )}

          {currentStep === "review" && completionPhase === "idle" && (
            <div className="ob-review-panel">
              <div className="ob-review-icon" aria-hidden="true">
                <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 2L2 7l10 5 10-5-10-5z" />
                  <path d="M2 17l10 5 10-5" />
                  <path d="M2 12l10 5 10-5" />
                </svg>
              </div>
              <h2 className="ob-review-title">Everything looks good</h2>
              <p className="ob-review-subtitle">Your workspace is configured and ready to launch.</p>
              <div className="ob-review-chips">
                <span className="ob-review-chip">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>
                  {pluginScope === "both" ? "Sales + Hiring" : pluginScope === "sales" ? "Sales analytics" : "Hiring analytics"}
                </span>
                {organizationName && (
                  <span className="ob-review-chip">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M9 9h6M9 13h4" /></svg>
                    {organizationName}
                  </span>
                )}
                {timezone && (
                  <span className="ob-review-chip">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>
                    {timezone}
                  </span>
                )}
                {(pluginScope === "sales" || pluginScope === "both") && salesSource && (
                  <span className="ob-review-chip">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /></svg>
                    Sales via {salesSource}
                  </span>
                )}
                {(pluginScope === "hiring" || pluginScope === "both") && hiringSource && (
                  <span className="ob-review-chip">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                    Hiring via {hiringSource}
                  </span>
                )}
              </div>
            </div>
          )}

          {currentStep === "review" && completionPhase !== "idle" && (
            <div className="ob-launch-overlay" aria-live="polite" aria-label="Setting up your workspace">
              <div className="ob-orbit-system">
                <div className="ob-orbit-ring ob-orbit-ring--outer">
                  <span className="ob-orbit-dot ob-orbit-dot--a" />
                  <span className="ob-orbit-dot ob-orbit-dot--c" />
                </div>
                <div className="ob-orbit-ring ob-orbit-ring--inner">
                  <span className="ob-orbit-dot ob-orbit-dot--b" />
                </div>
                <div className={`ob-orbit-core ${completionPhase === "success" ? "ob-orbit-core--success" : ""}`}>
                  {completionPhase === "success" ? (
                    <svg className="ob-checkmark" viewBox="0 0 52 52" aria-label="Setup complete">
                      <circle className="ob-checkmark-circle" cx="26" cy="26" r="23" />
                      <path className="ob-checkmark-path" d="M14 27l8 8 16-16" />
                    </svg>
                  ) : (
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="ob-launch-icon" aria-hidden="true">
                      <path d="M12 2L2 7l10 5 10-5-10-5z" />
                      <path d="M2 17l10 5 10-5" />
                      <path d="M2 12l10 5 10-5" />
                    </svg>
                  )}
                </div>
              </div>

              <p className="ob-launch-label">
                {completionPhase === "success"
                  ? "Workspace activated!"
                  : progressPct < 30
                  ? "Saving your configuration…"
                  : progressPct < 65
                  ? "Activating workspace…"
                  : "Almost there…"}
              </p>

              <div className="ob-launch-progress-track" role="progressbar" aria-label="Setup progress" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
                <div
                  className={`ob-launch-progress-fill ${completionPhase === "success" ? "ob-launch-progress-fill--success" : ""}`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {error ? <p className="auth-error">{error}</p> : null}

          {completionPhase === "idle" && (
            <div className="onboarding-actions">
              <button
                type="button"
                onClick={onBack}
                disabled={currentStepIndex === 0 || submitting}
                className="onboarding-btn-secondary"
              >
                Back
              </button>
              <button type="button" onClick={() => void onNext()} disabled={submitting} className={`onboarding-btn-primary ${currentStep === "review" ? "ob-finish-btn" : ""}`}>
                {currentStep === "review" ? "Launch workspace" : submitting ? "Saving…" : "Save and continue"}
              </button>
            </div>
          )}
        </article>
      </div>
    </section>
  );
}
