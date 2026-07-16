"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { API_BASE, buildAuthHeaders, clearSessionCache, ensureSessionProfile, fetchWithAuth } from "../lib/auth";
import { parseSalesFile } from "../lib/parse-sales-file";
import { CustomSelect } from "./CustomSelect";

type BillingStatus = {
  tier: "free" | "starter" | "pro" | "enterprise";
  active: boolean;
  status: string;
  stripeSubscriptionId?: string;
  plan?: string;
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  trialStart?: string | null;
  trialEnd?: string | null;
  cancelAtPeriodEnd?: boolean;
  canceledAt?: string | null;
  dunningStatus?: string | null;
  dunningStartedAt?: string | null;
  lastInvoiceStatus?: string | null;
};

type AiUsage = {
  used: number;
  limit: number;
  resetAt: string;
};

type BillingEntitlements = {
  tier: "free" | "starter" | "pro" | "enterprise";
  active: boolean;
  features: string[];
  inviteLimit?: number;
  memberLimit?: number;
};

type AuthMeResponse = {
  email?: string;
  fullName?: string;
  tenantId?: string;
  role?: "owner" | "admin" | "member";
  profilePhoto?: string | null;
};

type OrganizationMemberResponse = {
  id: string;
  userId: string;
  email: string;
  fullName: string;
  role: string;
};

type OrganizationResponse = {
  id?: string;
  tenantId: string;
  name: string;
  createdAt?: string;
  members: OrganizationMemberResponse[];
};

type OnboardingStep = {
  stepKey: string;
  payload: Record<string, unknown>;
};

type WorkspaceDetails = {
  organizationName: string;
  firstName: string;
  lastName: string;
  displayName: string;
  location: string;
  timezone: string;
  dedupKey: string;
};

type OnboardingStatusResponse = {
  status: "not_started" | "in_progress" | "completed";
  pluginScope: string | null;
  currentStep: string | null;
  completedAt: string | null;
  steps: OnboardingStep[];
};

type RefreshSyncPayload = {
  ok?: boolean;
  syncedCount?: number;
  errorCode?: string;
  message?: string;
};

type RefreshEndpointResponse = {
  ok?: boolean;
  refreshed?: number;
  sync?: RefreshSyncPayload;
  errorCode?: string;
  message?: string | string[];
};

type ProfileDraft = {
  firstName: string;
  lastName: string;
  displayName: string;
  jobTitle: string;
  email: string;
  location: string;
  timezone: string;
};

type OnboardingIntegrationsDraft = {
  salesSource: string;
  salesExternalId: string;
  salesGoogleSheetsLink: string;
  hiringSource: string;
  hiringExternalId: string;
  hiringGoogleSheetsLink: string;
  hiringCsvLink: string;
};

type TeamMember = {
  id: string;
  name: string;
  email: string;
  role: "Owner" | "Admin" | "Member";
  status: string;
  initials: string;
  accent: string;
};

// UsageItem removed

const PLAN_OPTIONS = [
  { tier: "free", label: "Free", price: "$0/mo", features: ["Basic dashboard access"], inviteLimit: 5, memberLimit: 5 },
  { tier: "starter", label: "Starter", price: "$19/mo", features: ["AI Recommendations"], inviteLimit: 10, memberLimit: 10 },
  { tier: "pro", label: "Pro", price: "$39/mo", features: ["AI Recommendations", "Advanced Analytics", "Plugin Config"], inviteLimit: 25, memberLimit: 25 },
  { tier: "enterprise", label: "Enterprise", price: "$99/mo", features: ["All features", "Member management", "CSV/PDF export"], inviteLimit: 100, memberLimit: 100 },
] as const;

const TIMEZONES = [
  "Asia/Kolkata (IST, UTC+05:30)",
  "UTC",
  "Europe/London (GMT/BST)",
  "America/New_York (ET)",
  "America/Los_Angeles (PT)",
  "Asia/Singapore (SGT)",
];

const DEFAULT_PROFILE: ProfileDraft = {
  firstName: "Sparsh",
  lastName: "Paliwal",
  displayName: "@sparsh",
  jobTitle: "Founder & CEO",
  email: "sparsh@zitboard.io",
  location: "Mumbai, India",
  timezone: "Asia/Kolkata (IST, UTC+05:30)",
};

const ACCENT_PALETTE = ["teal", "blue", "violet", "amber", "emerald", "rose", "stone"] as const;

const DEFAULT_ONBOARDING_INTEGRATIONS: OnboardingIntegrationsDraft = {
  salesSource: "",
  salesExternalId: "",
  salesGoogleSheetsLink: "",
  hiringSource: "",
  hiringExternalId: "",
  hiringGoogleSheetsLink: "",
  hiringCsvLink: "",
};

const SALES_SOURCE_OPTIONS = [
  { value: "salesforce", label: "Salesforce", description: "Connect your Salesforce opportunities." },
  { value: "hubspot", label: "HubSpot", description: "Sync HubSpot deals and contacts." },
  { value: "crm", label: "Custom CRM API", description: "Synchronize via custom CRM API." },
  { value: "csv-excel", label: "CSV or Excel", description: "Upload exported lead files." },
  { value: "webhook", label: "Custom Webhook", description: "Receive real-time lead updates." },
  { value: "google-sheets", label: "Google Sheets", description: "Import sales data from a spreadsheet." },
];

const HIRING_SOURCE_OPTIONS = [
  { value: "google-form", label: "Google Forms", description: "Import applicants from Google Forms." },
  { value: "workday", label: "Workday", description: "Sync Workday candidates." },
  { value: "greenhouse", label: "Greenhouse", description: "Connect with Greenhouse ATS." },
  { value: "google-sheets", label: "Google Sheets", description: "Read applicants from a live sheet." },
  { value: "csv-excel", label: "CSV or Excel", description: "Upload candidate spreadsheets." },
];

const ACCOUNT_TRIAL_DAYS = 7;
const SALES_STATUS_OPTIONS = new Set(["new", "contacted", "qualified", "won", "lost"]);
const HIRING_STAGE_OPTIONS = new Set(["applied", "screening", "interview", "offer", "hired", "rejected"]);

const STORAGE_KEYS = {
  avatar: "zitboard-profile-avatar",
  onboardingRefresh: "zitboard-onboarding-config-updated-at",
};

const DEFAULT_WORKSPACE: WorkspaceDetails = {
  organizationName: "Workspace",
  firstName: DEFAULT_PROFILE.firstName,
  lastName: DEFAULT_PROFILE.lastName,
  displayName: DEFAULT_PROFILE.displayName,
  location: DEFAULT_PROFILE.location,
  timezone: DEFAULT_PROFILE.timezone,
  dedupKey: "externalId",
};

function formatDate(value?: string | null) {
  const parsed = toDate(value);
  if (!parsed) return "N/A";
  return parsed.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatDateTime(value?: string | null) {
  const parsed = toDate(value);
  if (!parsed) return "N/A";
  return parsed.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function toDate(value?: string | null) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function asTrimmedString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function getPlanOption(tier?: BillingStatus["tier"]) {
  return PLAN_OPTIONS.find((plan) => plan.tier === tier) ?? PLAN_OPTIONS[2];
}

function getInitials(profile: ProfileDraft) {
  const first = profile.firstName.trim().charAt(0);
  const last = profile.lastName.trim().charAt(0);
  return `${first}${last}`.toUpperCase() || "SP";
}

function getMemberInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase() || "??";
}

function formatRole(role: string): TeamMember["role"] {
  const normalized = role.trim().toLowerCase();
  if (normalized === "owner") return "Owner";
  if (normalized === "admin") return "Admin";
  return "Member";
}

function splitFullName(fullName?: string) {
  const value = fullName?.trim() || "";
  if (!value) {
    return { firstName: DEFAULT_PROFILE.firstName, lastName: DEFAULT_PROFILE.lastName };
  }

  const parts = value.split(/\s+/);
  return {
    firstName: parts[0] || DEFAULT_PROFILE.firstName,
    lastName: parts.slice(1).join(" ") || "",
  };
}

function deriveHandle(email?: string, fullName?: string) {
  const emailPrefix = email?.split("@")[0]?.trim();
  if (emailPrefix) {
    return `@${emailPrefix}`;
  }

  const namePrefix = fullName?.split(/\s+/)[0]?.trim();
  return namePrefix ? `@${namePrefix.toLowerCase()}` : DEFAULT_PROFILE.displayName;
}

function extractWorkspaceDetails(status: OnboardingStatusResponse | null) {
  const workspacePayload = status?.steps.find((step) => step.stepKey === "common-workspace")?.payload;
  const crmPayload = status?.steps.find((step) => step.stepKey === "common-crm")?.payload;

  return {
    organizationName:
      typeof workspacePayload?.organizationName === "string" && workspacePayload.organizationName.trim().length > 0
        ? workspacePayload.organizationName.trim()
        : DEFAULT_WORKSPACE.organizationName,
    timezone:
      typeof workspacePayload?.timezone === "string" && workspacePayload.timezone.trim().length > 0
        ? workspacePayload.timezone.trim()
        : DEFAULT_WORKSPACE.timezone,
    firstName:
      typeof workspacePayload?.firstName === "string" && workspacePayload.firstName.trim().length > 0
        ? workspacePayload.firstName.trim()
        : DEFAULT_WORKSPACE.firstName,
    lastName:
      typeof workspacePayload?.lastName === "string" && workspacePayload.lastName.trim().length > 0
        ? workspacePayload.lastName.trim()
        : DEFAULT_WORKSPACE.lastName,
    displayName:
      typeof workspacePayload?.displayName === "string" && workspacePayload.displayName.trim().length > 0
        ? workspacePayload.displayName.trim()
        : DEFAULT_WORKSPACE.displayName,
    location:
      typeof workspacePayload?.location === "string" && workspacePayload.location.trim().length > 0
        ? workspacePayload.location.trim()
        : DEFAULT_WORKSPACE.location,
    dedupKey:
      typeof crmPayload?.dedupKey === "string" && crmPayload.dedupKey.trim().length > 0
        ? crmPayload.dedupKey.trim()
        : DEFAULT_WORKSPACE.dedupKey,
  };
}

function getOnboardingStepPayload(status: OnboardingStatusResponse | null, stepKey: string) {
  const payload = status?.steps.find((step) => step.stepKey === stepKey)?.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return {} as Record<string, unknown>;
  }
  return payload as Record<string, unknown>;
}

function extractOnboardingIntegrations(status: OnboardingStatusResponse | null): OnboardingIntegrationsDraft {
  const salesPayload = getOnboardingStepPayload(status, "sales-required");
  const hiringPayload = getOnboardingStepPayload(status, "hiring-required");

  return {
    salesSource: asTrimmedString(salesPayload.source),
    salesExternalId: asTrimmedString(salesPayload.externalId),
    salesGoogleSheetsLink: asTrimmedString(salesPayload.googleSheetsLink),
    hiringSource: asTrimmedString(hiringPayload.source),
    hiringExternalId: asTrimmedString(hiringPayload.externalId),
    hiringGoogleSheetsLink: asTrimmedString(hiringPayload.googleSheetsLink),
    hiringCsvLink: asTrimmedString(hiringPayload.csvLink),
  };
}

function hasOnboardingStep(status: OnboardingStatusResponse | null, stepKey: string) {
  return Boolean(status?.steps.some((step) => step.stepKey === stepKey));
}

function toTeamMembers(organization: OrganizationResponse | null, currentEmail?: string): TeamMember[] {
  return organization?.members?.map((member, index) => {
    const role = formatRole(member.role);
    return {
      id: member.id,
      name: member.fullName,
      email: member.email,
      role,
      status: member.email === currentEmail ? "Current user" : "Active",
      initials: getMemberInitials(member.fullName),
      accent: ACCENT_PALETTE[index % ACCENT_PALETTE.length],
    };
  }) ?? [];
}

// buildUsageSummary removed

function readStoredValue<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;

  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveStoredValue<T>(key: string, value: T) {
  window.localStorage.setItem(key, JSON.stringify(value));
}

export function ProfileWorkspace() {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [entitlements, setEntitlements] = useState<BillingEntitlements | null>(null);
  const [organization, setOrganization] = useState<OrganizationResponse | null>(null);
  const [workspace, setWorkspace] = useState(DEFAULT_WORKSPACE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [profile, setProfile] = useState<ProfileDraft>(DEFAULT_PROFILE);
  const [onboardingStatus, setOnboardingStatus] = useState<OnboardingStatusResponse | null>(null);
  const [onboardingIntegrations, setOnboardingIntegrations] = useState<OnboardingIntegrationsDraft>(DEFAULT_ONBOARDING_INTEGRATIONS);
  const [salesUploadFile, setSalesUploadFile] = useState<File | null>(null);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [currentRole, setCurrentRole] = useState<"owner" | "admin" | "member">("member");
  const [aiUsage, setAiUsage] = useState<AiUsage | null>(null);
  const router = useRouter();
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [crmStatus, setCrmStatus] = useState<Record<string, boolean>>({
    salesforce: false,
    hubspot: false,
  });
  const [checkingCrm, setCheckingCrm] = useState(false);
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");

  const [toast, setToast] = useState<{ message: string; type: "success" | "warning" | "error" } | null>(null);
  const [disconnecting, setDisconnecting] = useState<string | null>(null);

  function showToast(message: string, type: "success" | "warning" | "error" = "success") {
    setToast({ message, type });
    window.setTimeout(() => {
      setToast(null);
    }, 4500);
  }

  useEffect(() => {
    if (bannerMessage) {
      const timer = setTimeout(() => {
        setBannerMessage(null);
      }, 15000);
      return () => clearTimeout(timer);
    }
  }, [bannerMessage]);

  async function handleDisconnectCrm(provider: string) {
    if (!tenantId) return;
    if (!window.confirm(`Are you sure you want to disconnect ${provider === "salesforce" ? "Salesforce" : "HubSpot"}? This will permanently delete all synchronized leads and records.`)) {
      return;
    }

    setDisconnecting(provider);
    try {
      const res = await fetchWithAuth(`${API_BASE}/integrations/disconnect?tenantId=${tenantId}&provider=${provider}`, {
        method: "DELETE",
      });

      if (!res.ok) {
        throw new Error(`Failed to disconnect ${provider}`);
      }

      setCrmStatus((current) => ({
        ...current,
        [provider]: false,
      }));

      showToast(`Successfully disconnected ${provider === "salesforce" ? "Salesforce" : "HubSpot"}.`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Disconnect failed", "error");
    } finally {
      setDisconnecting(null);
    }
  }

  async function loadInitial() {
    setLoading(true);
    setError(null);

    try {
      const [statusRes, entitlementsRes, meRes, onboardingRes, organizationRes, aiUsageRes] = await Promise.all([
        fetchWithAuth(`${API_BASE}/billing/status`, {}),
        fetchWithAuth(`${API_BASE}/billing/entitlements`, {}),
        fetchWithAuth(`${API_BASE}/auth/me`, {}),
        fetchWithAuth(`${API_BASE}/onboarding/status`, {}),
        fetchWithAuth(`${API_BASE}/organization`, {}),
        fetchWithAuth(`${API_BASE}/assistant/usage`, {}).catch(() => null),
      ]);

      if (!statusRes.ok || !entitlementsRes.ok) {
        throw new Error("Unable to load profile details");
      }

      setStatus((await statusRes.json()) as BillingStatus);
      setEntitlements((await entitlementsRes.json()) as BillingEntitlements);
      if (aiUsageRes && aiUsageRes.ok) {
        setAiUsage((await aiUsageRes.json()) as AiUsage);
      }

      const me = meRes.ok ? (await meRes.json()) as AuthMeResponse : null;
      const onboarding = onboardingRes.ok ? (await onboardingRes.json()) as OnboardingStatusResponse : null;
      const org = organizationRes.ok ? (await organizationRes.json()) as OrganizationResponse : null;
      const workspaceDetails = extractWorkspaceDetails(onboarding);

      if (me?.tenantId) {
        setTenantId(me.tenantId);
        setCheckingCrm(true);
        try {
          const [sfRes, hsRes] = await Promise.all([
            fetchWithAuth(`${API_BASE}/integrations/status?tenantId=${me.tenantId}&provider=salesforce`, {}),
            fetchWithAuth(`${API_BASE}/integrations/status?tenantId=${me.tenantId}&provider=hubspot`, {}),
          ]);
          const sfData = sfRes.ok ? await sfRes.json() : null;
          const hsData = hsRes.ok ? await hsRes.json() : null;
          setCrmStatus({
            salesforce: !!sfData?.connected,
            hubspot: !!hsData?.connected,
          });
        } catch (crmErr) {
          console.error("Failed to load connection status:", crmErr);
        } finally {
          setCheckingCrm(false);
        }
      }

      setOrganization(org);
      setOnboardingStatus(onboarding);
      setOnboardingIntegrations(extractOnboardingIntegrations(onboarding));
      setWorkspace({
        ...workspaceDetails,
        organizationName: org?.name?.trim() || workspaceDetails.organizationName,
      });
      setCurrentRole(me?.role || "member");
      setProfile({
        ...DEFAULT_PROFILE,
        ...splitFullName(me?.fullName),
        firstName: workspaceDetails.firstName || splitFullName(me?.fullName).firstName,
        lastName: workspaceDetails.lastName || splitFullName(me?.fullName).lastName,
        displayName: workspaceDetails.displayName || deriveHandle(me?.email, me?.fullName),
        email: me?.email || DEFAULT_PROFILE.email,
        location: workspaceDetails.location || DEFAULT_PROFILE.location,
        timezone: workspaceDetails.timezone,
      });
      setTeamMembers(toTeamMembers(org, me?.email));
      const backendPhoto = me?.profilePhoto
        ? (API_BASE.endsWith("/api") ? API_BASE.slice(0, -4) : API_BASE) + me.profilePhoto
        : null;
      setAvatarPreview(backendPhoto || readStoredValue<string | null>(STORAGE_KEYS.avatar, null));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const querySyncSource = params.get("syncSource");
      const queryStatus = params.get("status");
      const queryMessage = params.get("message");
      if (querySyncSource && queryStatus) {
        if (queryStatus === "success") {
          setBannerMessage(`Successfully connected ${querySyncSource === "salesforce" ? "Salesforce" : "HubSpot"}!`);
          setCrmStatus((prev) => ({ ...prev, [querySyncSource]: true }));
          const cleanUrl = window.location.pathname;
          window.history.replaceState({}, document.title, cleanUrl);
        } else if (queryStatus === "error") {
          setError(queryMessage || `Failed to connect ${querySyncSource || "provider"}`);
          const cleanUrl = window.location.pathname;
          window.history.replaceState({}, document.title, cleanUrl);
        }
      }
    }
  }, []);

  useEffect(() => {
    void loadInitial();
  }, []);

  const timezoneOptions = useMemo(() => TIMEZONES.map((tz) => ({ value: tz, label: tz })), []);
  const plan = useMemo(() => getPlanOption(status?.tier), [status?.tier]);
  const planLabel = status?.plan || `${plan.label} Plan`;
  const cycleProgress = useMemo(() => {
    const dayMs = 24 * 60 * 60 * 1000;
    const now = Date.now();

    if (status?.tier && status.tier !== "free") {
      const periodStart = toDate(status.currentPeriodStart)?.getTime() ?? null;
      const periodEnd = toDate(status.currentPeriodEnd)?.getTime() ?? null;

      if (periodStart && periodEnd && periodEnd > periodStart) {
        const msRemaining = Math.max(0, periodEnd - now);
        const daysLeft = Math.max(0, Math.ceil(msRemaining / dayMs));
        const percentLeft = Math.max(0, Math.min(100, Math.floor((msRemaining / (periodEnd - periodStart)) * 100)));

        return {
          label: "Time left in billing cycle",
          days: daysLeft,
          percent: percentLeft,
          endPrefix: "Renews",
          endLabel: formatDate(new Date(periodEnd).toISOString()),
        };
      }

      return {
        label: "Time left in billing cycle",
        days: null,
        percent: 0,
        endPrefix: "Renews",
        endLabel: "N/A",
      };
    }

    const trialStart = toDate(organization?.createdAt)?.getTime() ?? null;
    if (trialStart) {
      const trialEnd = trialStart + ACCOUNT_TRIAL_DAYS * dayMs;
      const msRemaining = Math.max(0, trialEnd - now);
      const daysLeft = Math.max(0, Math.ceil(msRemaining / dayMs));
      const percentLeft = Math.max(0, Math.min(100, Math.floor((msRemaining / (trialEnd - trialStart)) * 100)));

      return {
        label: "Time left in free trial",
        days: daysLeft,
        percent: percentLeft,
        endPrefix: "Trial ends",
        endLabel: formatDate(new Date(trialEnd).toISOString()),
      };
    }

    return {
      label: "Time left in free trial",
      days: null,
      percent: 0,
      endPrefix: "Trial ends",
      endLabel: "N/A",
    };
  }, [organization?.createdAt, status?.currentPeriodEnd, status?.currentPeriodStart, status?.tier]);
  const planMeta = cycleProgress.endLabel === "N/A" ? null : `${cycleProgress.endPrefix} ${cycleProgress.endLabel}`;

  const showSalesExternalId = onboardingIntegrations.salesSource === "crm" || onboardingIntegrations.salesSource === "webhook";
  const showSalesGoogleSheetsLink = onboardingIntegrations.salesSource === "google-sheets";
  const showHiringExternalId = ["google-form", "workday", "greenhouse"].includes(onboardingIntegrations.hiringSource);
  const showHiringGoogleSheetsLink = onboardingIntegrations.hiringSource === "google-sheets";
  const showHiringCsvLink = onboardingIntegrations.hiringSource === "csv-excel";

  const activeFeatures = entitlements?.features ?? [];
  const hasDunning = Boolean(status?.dunningStatus);

  async function handleCancel() {
    setActionBusy(true);
    try {
      await fetchWithAuth(`${API_BASE}/billing/cancel`, { method: "POST" });
      await loadBilling();
      setBannerMessage("Cancellation scheduled for the current billing cycle.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleResume() {
    setActionBusy(true);
    try {
      await fetchWithAuth(`${API_BASE}/billing/resume`, { method: "POST" });
      await loadBilling();
      setBannerMessage("Subscription resumed.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setActionBusy(false);
    }
  }

  async function handlePortal() {
    setActionBusy(true);
    try {
      const res = await fetchWithAuth(`${API_BASE}/billing/portal`, { method: "POST" });
      if (res.ok) {
        const data = (await res.json()) as { url: string };
        window.open(data.url, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setActionBusy(false);
    }
  }

  async function loadOrganization() {
    const res = await fetchWithAuth(`${API_BASE}/organization`, {});
    if (!res.ok) {
      setOrganization(null);
      setTeamMembers([]);
      return;
    }

    const org = (await res.json()) as OrganizationResponse;
    setOrganization(org);
    setTeamMembers(toTeamMembers(org, profile.email));
    setWorkspace((current) => ({ ...current, organizationName: org.name || current.organizationName }));
  }

  async function loadBilling() {
    try {
      const [statusRes, entitlementsRes] = await Promise.all([
        fetchWithAuth(`${API_BASE}/billing/status`, {}),
        fetchWithAuth(`${API_BASE}/billing/entitlements`, {}),
      ]);

      if (!statusRes.ok || !entitlementsRes.ok) {
        throw new Error("Unable to load billing details");
      }

      setStatus((await statusRes.json()) as BillingStatus);
      setEntitlements((await entitlementsRes.json()) as BillingEntitlements);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function handleAvatarClick() {
    avatarInputRef.current?.click();
  }

  async function handleAvatarSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      alert("File size exceeds 5MB limit.");
      return;
    }

    setSaveState("saving");
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetchWithAuth(`${API_BASE}/auth/profile-photo`, {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.message || "Failed to upload profile photo");
      }

      const data = (await res.json()) as { profilePhoto: string };
      const backendPhoto = (API_BASE.endsWith("/api") ? API_BASE.slice(0, -4) : API_BASE) + data.profilePhoto;
      setAvatarPreview(backendPhoto);
      setBannerMessage("Profile photo uploaded successfully!");
      setSaveState("saved");
      window.setTimeout(() => setSaveState("idle"), 2200);

      // Force refresh session profile cache and notify other components
      void ensureSessionProfile(true).then(() => {
        window.dispatchEvent(new Event("profile-updated"));
      });
    } catch (err) {
      setError((err as Error).message);
      setSaveState("idle");
    }
  }

  function handleProfileField<K extends keyof ProfileDraft>(field: K, value: ProfileDraft[K]) {
    if (field === "timezone") {
      setWorkspace((current) => ({ ...current, timezone: value as string }));
    }
    setProfile((current) => ({ ...current, [field]: value }));
  }

  function handleOnboardingField<K extends keyof OnboardingIntegrationsDraft>(
    field: K,
    value: OnboardingIntegrationsDraft[K],
  ) {
    setOnboardingIntegrations((current) => ({ ...current, [field]: value }));
  }

  function handleSalesSourceChange(value: string) {
    const salesPayload = getOnboardingStepPayload(onboardingStatus, "sales-required");
    const previousGoogleSheetsLink = asTrimmedString(salesPayload.googleSheetsLink);

    if ((value === "salesforce" || value === "hubspot") && previousGoogleSheetsLink) {
      showToast(
        `As soon as you connect to ${value === "salesforce" ? "Salesforce" : "HubSpot"}, your data from the Google Sheets or anything else is going to be deleted from the database.`,
        "warning"
      );
    }

    setOnboardingIntegrations((current) => ({
      ...current,
      salesSource: value,
      salesExternalId: value === "crm" || value === "webhook" ? current.salesExternalId : "",
      salesGoogleSheetsLink: value === "google-sheets" ? current.salesGoogleSheetsLink : "",
    }));
  }

  function handleHiringSourceChange(value: string) {
    setOnboardingIntegrations((current) => ({
      ...current,
      hiringSource: value,
      hiringExternalId: ["google-form", "workday", "greenhouse"].includes(value) ? current.hiringExternalId : "",
      hiringGoogleSheetsLink: value === "google-sheets" ? current.hiringGoogleSheetsLink : "",
      hiringCsvLink: value === "csv-excel" ? current.hiringCsvLink : "",
    }));
  }

  async function saveOnboardingStep(stepKey: string, payload: Record<string, unknown>) {
    const response = await fetchWithAuth(
      `${API_BASE}/onboarding/step`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stepKey, payload }),
      },
    );

    if (!response.ok) {
      let message = `Failed to save ${stepKey} details`;
      try {
        const body = (await response.json()) as { message?: string | string[] };
        if (Array.isArray(body.message) && body.message.length > 0) {
          message = body.message.join(", ");
        } else if (typeof body.message === "string" && body.message.trim().length > 0) {
          message = body.message;
        }
      } catch {
        // Use fallback message when the response body is unavailable.
      }
      throw new Error(message);
    }

    return (await response.json()) as OnboardingStatusResponse;
  }

  async function parseRefreshWarning(kind: "sales" | "hiring", response: Response): Promise<string | null> {
    const label = kind === "sales" ? "Sales sync" : "Hiring sync";

    if (!response.ok) {
      let message = `${label} failed.`;

      try {
        const body = (await response.json()) as RefreshEndpointResponse;
        if (Array.isArray(body.message) && body.message.length > 0) {
          message = `${label} failed: ${body.message.join(", ")}`;
        } else if (typeof body.message === "string" && body.message.trim().length > 0) {
          message = `${label} failed: ${body.message.trim()}`;
        }
      } catch {
        // Keep fallback when response body is unavailable.
      }

      return message;
    }

    try {
      const body = (await response.json()) as RefreshEndpointResponse;
      // Top-level envelope: { ok: false, message } — returned by plugins controller on sync failure.
      if (body.ok === false) {
        const detail = typeof body.message === "string" && body.message.trim().length > 0
          ? body.message.trim()
          : typeof body.errorCode === "string" && body.errorCode.trim().length > 0
            ? body.errorCode
            : "configuration requires attention.";
        return `${label} needs attention: ${detail}`;
      }
      // Nested envelope: { sync: { ok: false, message } } — returned by refreshSalesAggregates.
      if (body.sync?.ok === false) {
        const detail = typeof body.sync.message === "string" && body.sync.message.trim().length > 0
          ? body.sync.message.trim()
          : "configuration requires attention.";
        return `${label} needs attention: ${detail}`;
      }
    } catch {
      // Success responses without JSON are treated as no warning.
    }

    return null;
  }

  function handleInviteMember() {
    setInviteModalOpen(true);
  }

  async function submitInviteMember(email: string, name: string) {
    if (!email.trim()) return;
    const fullName = name.trim() || email.split("@")[0];

    setInviteBusy(true);
    try {
      const res = await fetchWithAuth(
        `${API_BASE}/organization/members`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: email.trim(), fullName, role: "member" }),
        },
      );

      if (!res.ok) {
        throw new Error("Failed to invite member");
      }

      await loadOrganization();
      setBannerMessage(`${fullName} invited to the workspace.`);
      setInviteModalOpen(false);
      setInviteEmail("");
      setInviteName("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setInviteBusy(false);
    }
  }

  function downloadBlob(filename: string, blob: Blob) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function handleExportData() {
    const XLSX = await import("xlsx");

    const payload = {
      profile,
      workspace,
      onboardingIntegrations,
      teamMembers,
      billing: status,
      entitlements,
      organization,
    };

    downloadBlob(
      "zitboard-profile-export.json",
      new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
    );

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([profile]), "Profile");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([workspace]), "Workspace");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([onboardingIntegrations]), "Onboarding");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(teamMembers), "Team");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([{ ...(status ?? {}), ...(entitlements ?? {}) }]), "Billing");

    const workbookBuffer = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
    downloadBlob(
      "zitboard-profile-export.xlsx",
      new Blob([workbookBuffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
    );

    setBannerMessage("Profile data exported as JSON and Excel.");
  }

  async function handleLogout() {
    try {
      await fetch(`${API_BASE}/auth/logout`, {
        method: "POST",
        credentials: "include",
        headers: buildAuthHeaders(),
      });
    } catch {
      // Proceed with client-side logout even if the server call fails
    }
    clearSessionCache();
    window.location.replace("https://www.zitboard.dev");
  }

  function handleDeleteAccount() {
    if (!window.confirm("Delete account? This should eventually require a second confirmation and server-side deletion.")) {
      return;
    }
    setBannerMessage("Delete account UI is staged. Wire the destructive endpoint next.");
  }

  async function handleSave() {
    setSaveState("saving");

    try {
      const normalizedDedupKey = workspace.dedupKey.trim() || DEFAULT_WORKSPACE.dedupKey;
      const normalizedSalesSource =
        onboardingIntegrations.salesSource ||
        asTrimmedString(getOnboardingStepPayload(onboardingStatus, "sales-required").source) ||
        "crm";

      const activeCrm = crmStatus.salesforce ? "salesforce" : crmStatus.hubspot ? "hubspot" : null;
      if (activeCrm && normalizedSalesSource !== activeCrm) {
        throw new Error(`Please disconnect ${activeCrm === "salesforce" ? "Salesforce" : "HubSpot"} first before switching to another sales source.`);
      }

      const normalizedHiringSource =
        onboardingIntegrations.hiringSource ||
        asTrimmedString(getOnboardingStepPayload(onboardingStatus, "hiring-required").source) ||
        "google-form";

      let latestStatus = await saveOnboardingStep("common-workspace", {
        organizationName: workspace.organizationName,
        firstName: profile.firstName.trim(),
        lastName: profile.lastName.trim(),
        displayName: profile.displayName.trim(),
        location: profile.location.trim(),
        timezone: profile.timezone.trim(),
      });

      latestStatus = await saveOnboardingStep("common-crm", {
        dedupKey: normalizedDedupKey,
      });

      if (hasOnboardingStep(onboardingStatus, "sales-required")) {
        const existingSalesPayload = getOnboardingStepPayload(onboardingStatus, "sales-required");
        const salesSource = normalizedSalesSource || "crm";
        const previousSalesExternalId = asTrimmedString(existingSalesPayload.externalId);
        const previousSalesGoogleSheetsLink = asTrimmedString(existingSalesPayload.googleSheetsLink);
        const salesPayload: Record<string, unknown> = {
          ...existingSalesPayload,
          source: salesSource,
          status: SALES_STATUS_OPTIONS.has(asTrimmedString(existingSalesPayload.status))
            ? asTrimmedString(existingSalesPayload.status)
            : "new",
          valueEstimate:
            typeof existingSalesPayload.valueEstimate === "number" ||
            ["low", "mid", "high"].includes(asTrimmedString(existingSalesPayload.valueEstimate))
              ? existingSalesPayload.valueEstimate
              : "mid",
          uploadFileName: salesSource === "csv-excel" ? asTrimmedString(existingSalesPayload.uploadFileName) : "",
          uploadFileType: salesSource === "csv-excel" ? asTrimmedString(existingSalesPayload.uploadFileType) : "",
          uploadFileSize:
            salesSource === "csv-excel" && typeof existingSalesPayload.uploadFileSize === "number"
              ? existingSalesPayload.uploadFileSize
              : 0,
        };

        if (salesSource === "salesforce" || salesSource === "hubspot") {
          if (!crmStatus[salesSource]) {
            throw new Error(`Please connect your ${salesSource === "salesforce" ? "Salesforce" : "HubSpot"} account first.`);
          }
          salesPayload.externalId = salesSource;
          salesPayload.googleSheetsLink = "";
        } else if (salesSource === "google-sheets") {
          const salesGoogleSheetsLink = onboardingIntegrations.salesGoogleSheetsLink.trim() || previousSalesGoogleSheetsLink;
          if (!salesGoogleSheetsLink) {
            throw new Error("Sales Google Sheets link is required for the selected sales source.");
          }
          salesPayload.googleSheetsLink = salesGoogleSheetsLink;
          salesPayload.externalId = previousSalesExternalId || `import_${Date.now()}`;
        } else if (salesSource === "crm" || salesSource === "webhook") {
          const salesExternalId = onboardingIntegrations.salesExternalId.trim() || previousSalesExternalId;
          if (!salesExternalId) {
            throw new Error("Sales source record ID is required for the selected sales source.");
          }
          salesPayload.externalId = salesExternalId;
          salesPayload.googleSheetsLink = "";
        } else {
          salesPayload.externalId = previousSalesExternalId || `import_${Date.now()}`;
          salesPayload.googleSheetsLink = "";
        }

        latestStatus = await saveOnboardingStep("sales-required", salesPayload);

        if (salesSource === "csv-excel" && salesUploadFile) {
          const { leads } = await parseSalesFile(salesUploadFile);
          if (leads.length === 0) {
            throw new Error(
              "No valid sales records found in the uploaded file. Check that it has columns like Company, Value, and Status.",
            );
          }
          const ingestRes = await fetchWithAuth(
            `${API_BASE}/sales/ingest`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ leads }),
            },
          );
          if (!ingestRes.ok) {
            const body = (await ingestRes.json().catch(() => null)) as { message?: string } | null;
            throw new Error(body?.message || `Sales data ingestion failed (${ingestRes.status})`);
          }
        }
      }

      if (hasOnboardingStep(onboardingStatus, "hiring-required")) {
        const existingHiringPayload = getOnboardingStepPayload(onboardingStatus, "hiring-required");
        const hiringSource = normalizedHiringSource || "google-form";
        const previousHiringExternalId = asTrimmedString(existingHiringPayload.externalId);
        const previousHiringGoogleSheetsLink = asTrimmedString(existingHiringPayload.googleSheetsLink);
        const previousHiringCsvLink = asTrimmedString(existingHiringPayload.csvLink);

        const hiringPayload: Record<string, unknown> = {
          ...existingHiringPayload,
          source: hiringSource,
          stage: HIRING_STAGE_OPTIONS.has(asTrimmedString(existingHiringPayload.stage))
            ? asTrimmedString(existingHiringPayload.stage)
            : "applied",
          syncMode: hiringSource === "google-sheets" ? "google-sheets" : hiringSource === "csv-excel" ? "csv-link" : "webhook",
          googleSheetsLink: "",
          csvLink: "",
          uploadFileName: "",
          uploadFileType: "",
          uploadFileSize: 0,
        };

        if (hiringSource === "google-form" || hiringSource === "workday" || hiringSource === "greenhouse") {
          const hiringExternalId = onboardingIntegrations.hiringExternalId.trim() || previousHiringExternalId;
          if (!hiringExternalId) {
            throw new Error("Hiring source ID or link is required for the selected hiring source.");
          }
          hiringPayload.externalId = hiringExternalId;
        } else if (hiringSource === "google-sheets") {
          hiringPayload.externalId = previousHiringExternalId || `import_${Date.now()}`;

          const hiringGoogleSheetsLink = onboardingIntegrations.hiringGoogleSheetsLink.trim() || previousHiringGoogleSheetsLink;
          if (!hiringGoogleSheetsLink) {
            throw new Error("Hiring Google Sheets link is required for the selected hiring source.");
          }

          hiringPayload.googleSheetsLink = hiringGoogleSheetsLink;
          hiringPayload.syncMode = "google-sheets";
        } else if (hiringSource === "csv-excel") {
          hiringPayload.externalId = previousHiringExternalId || `import_${Date.now()}`;

          const hiringCsvLink = onboardingIntegrations.hiringCsvLink.trim() || previousHiringCsvLink;
          if (!hiringCsvLink) {
            throw new Error("Hiring CSV link is required for the selected hiring source.");
          }

          hiringPayload.csvLink = hiringCsvLink;
          hiringPayload.syncMode = "csv-link";
        } else {
          hiringPayload.externalId = previousHiringExternalId || `import_${Date.now()}`;
        }

        latestStatus = await saveOnboardingStep("hiring-required", hiringPayload);
      }

      const [salesRefreshResponse, hiringRefreshResponse] = await Promise.all([
        fetchWithAuth(`${API_BASE}/plugins/analytics/refresh/sales`, { method: "POST" }),
        fetchWithAuth(`${API_BASE}/plugins/analytics/refresh/hiring`, { method: "POST" }),
      ]);

      const refreshWarnings = (
        await Promise.all([
          parseRefreshWarning("sales", salesRefreshResponse),
          parseRefreshWarning("hiring", hiringRefreshResponse),
        ])
      ).filter((warning): warning is string => Boolean(warning));

      window.localStorage.setItem(STORAGE_KEYS.onboardingRefresh, String(Date.now()));
      window.dispatchEvent(new CustomEvent("zitboard:onboarding-config-updated"));

      setOnboardingStatus(latestStatus);
      setOnboardingIntegrations(extractOnboardingIntegrations(latestStatus));

      setWorkspace((current) => ({
        ...current,
        firstName: profile.firstName.trim(),
        lastName: profile.lastName.trim(),
        displayName: profile.displayName.trim(),
        location: profile.location.trim(),
        timezone: profile.timezone.trim(),
        dedupKey: normalizedDedupKey,
      }));

      if (refreshWarnings.length > 0) {
        setBannerMessage(`Profile and onboarding details saved. ${refreshWarnings.join(" ")}`);
      } else {
        setBannerMessage("Profile and onboarding details saved.");
      }
      setSaveState("saved");
      window.setTimeout(() => setSaveState("idle"), 2200);

      // Force refresh session profile cache and notify other components
      void ensureSessionProfile(true).then(() => {
        window.dispatchEvent(new Event("profile-updated"));
      });
    } catch (err) {
      setError((err as Error).message);
      setSaveState("idle");
    }
  }

  const avatarLabel = `${profile.firstName} ${profile.lastName}`.trim();
  const initials = getInitials(profile);

  if (loading) {
    return (
      <div className="billing-page account-page" role="main" aria-busy="true">
        <div className="loading-skeleton" aria-label="Loading profile workspace">
          <div className="skeleton-block account-hero-skeleton" />
          <div className="skeleton-block account-panel-skeleton" />
          <div className="skeleton-row">
            <div className="skeleton-block account-panel-skeleton" />
            <div className="skeleton-block account-panel-skeleton" />
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="billing-page account-page" role="alert">
        <section className="card error-card">
          <h2>Profile Error</h2>
          <p>{error}</p>
          <button onClick={() => void loadInitial()}>Retry</button>
        </section>
      </div>
    );
  }

  return (
    <div className="billing-page account-page" role="main">
      {saveState === "saving" && (
        <div className="ob-launch-overlay" style={{ zIndex: 10000 }} aria-live="polite" aria-label="Saving changes and syncing data">
          <div className="ob-orbit-system">
            <div className="ob-orbit-ring ob-orbit-ring--outer">
              <span className="ob-orbit-dot ob-orbit-dot--a" />
              <span className="ob-orbit-dot ob-orbit-dot--c" />
            </div>
            <div className="ob-orbit-ring ob-orbit-ring--inner">
              <span className="ob-orbit-dot ob-orbit-dot--b" />
            </div>
            <div className="ob-orbit-core">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="ob-launch-icon" aria-hidden="true">
                <path d="M12 2L2 7l10 5 10-5-10-5z" />
                <path d="M2 17l10 5 10-5" />
                <path d="M2 12l10 5 10-5" />
              </svg>
            </div>
          </div>
          <p className="ob-launch-label">Ingesting data and running analytics pipeline...</p>
        </div>
      )}
      {toast && (
        <div style={{
          position: "fixed",
          top: "20px",
          right: "20px",
          zIndex: 9999,
          padding: "1rem 1.5rem",
          borderRadius: "10px",
          backgroundColor: "rgba(30, 41, 59, 0.9)",
          backdropFilter: "blur(8px)",
          border: toast.type === "warning" ? "1px solid rgba(245, 158, 11, 0.5)" : "1px solid rgba(255, 255, 255, 0.1)",
          boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.3)",
          display: "flex",
          alignItems: "center",
          gap: "0.75rem",
          color: "#FFFFFF",
          maxWidth: "380px",
          pointerEvents: "none",
        }}>
          {toast.type === "warning" ? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#F59E0B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>
              <line x1="12" y1="9" x2="12" y2="13"/>
              <line x1="12" y1="17" x2="12" y2="17.01"/>
            </svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
              <polyline points="22 4 12 14.01 9 11.01"/>
            </svg>
          )}
          <span style={{ fontSize: "0.875rem", fontWeight: 500 }}>{toast.message}</span>
        </div>
      )}
      <header className="account-hero">
        <div>
          <p className="kicker">Profile &amp; Account</p>
          <h1>Manage your identity and workspace preferences</h1>
          <p>Keep your public profile, billing health, onboarding details, and team settings in one place.</p>
        </div>
        <div className="account-hero-actions">
          {bannerMessage && <span className="account-save-state">{bannerMessage}</span>}
          <button className="account-save-button" onClick={handleSave} disabled={saveState === "saving"}>
            {saveState === "saving" ? "Saving..." : saveState === "saved" ? "Saved" : "Save changes"}
          </button>
        </div>
      </header>

      {hasDunning && (
        <section className="card error-card account-alert" role="alert" aria-label="Payment issue">
          <h3>Payment attention required</h3>
          <p>
            Your subscription is in <strong>{status?.dunningStatus}</strong>
            {status?.dunningStartedAt ? ` since ${formatDate(status.dunningStartedAt)}` : ""}. Update your payment method to avoid interruption.
          </p>
          <button onClick={handlePortal} disabled={actionBusy}>
            Manage payment method
          </button>
        </section>
      )}

      <section className="card account-identity-card">
        <div className="account-section-head">
          <div>
            <p className="account-eyebrow">Identity</p>
            <h2>Your profile for ZitBoard.</h2>
          </div>
          <button className="account-secondary-button" type="button" onClick={handleAvatarClick}>
            Change photo
          </button>
        </div>

        <div className="account-identity-summary">
          <div className="account-avatar-wrap">
            {avatarPreview ? (
              <Image className="account-avatar-image" src={avatarPreview} alt={avatarLabel} width={80} height={80} unoptimized />
            ) : (
              <div className="account-avatar">{initials}</div>
            )}
          </div>

          <div className="account-identity-copy">
            <div className="account-name-row">
              <div>
                <h3>{avatarLabel}</h3>
                <p>{profile.displayName} · {profile.email}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="account-workspace-banner">
          <div>
            <span className="account-eyebrow">Workspace</span>
            <h3>{workspace.organizationName}</h3>
          </div>
          <div className="account-workspace-meta">
            <div>
              <span>Timezone</span>
              <strong>{workspace.timezone}</strong>
            </div>
            <div>
              <span>CRM dedup key</span>
              <strong>{workspace.dedupKey}</strong>
            </div>
          </div>
        </div>

        <input ref={avatarInputRef} type="file" accept="image/*" hidden onChange={handleAvatarSelect} />

        <div className="account-form-grid">
          <label className="account-field">
            <span>First name</span>
            <input value={profile.firstName} onChange={(event) => handleProfileField("firstName", event.target.value)} />
          </label>
          <label className="account-field">
            <span>Last name</span>
            <input value={profile.lastName} onChange={(event) => handleProfileField("lastName", event.target.value)} />
          </label>
          <label className="account-field">
            <span>Display name</span>
            <input value={profile.displayName} onChange={(event) => handleProfileField("displayName", event.target.value)} />
          </label>
          <label className="account-field">
            <span>Job title</span>
            <input value={profile.jobTitle} onChange={(event) => handleProfileField("jobTitle", event.target.value)} />
          </label>
          <label className="account-field">
            <span>Email address</span>
            <input type="email" value={profile.email} onChange={(event) => handleProfileField("email", event.target.value)} />
          </label>
          <label className="account-field">
            <span>Location</span>
            <input value={profile.location} onChange={(event) => handleProfileField("location", event.target.value)} />
          </label>
          <div className="account-field">
            <span>Timezone</span>
            <CustomSelect
              value={profile.timezone}
              options={timezoneOptions}
              onChange={(value) => handleProfileField("timezone", value)}
            />
          </div>
        </div>
      </section>

      <div className="account-two-column-grid">
        <section className="card account-plan-card">
          <div className="account-section-head">
            <div>
              <p className="account-eyebrow">Plan &amp; usage</p>
              <h2>Current billing cycle</h2>
            </div>
            <Link className="account-secondary-button" href="/pricing">
              Upgrade
            </Link>
          </div>

          <div className="account-plan-summary">
            <div>
              <p className="account-plan-title">{planLabel}</p>
              {planMeta && <p className="account-plan-meta">{planMeta}</p>}
            </div>
          </div>

          <div className="account-usage-list">
            <div className="account-usage-item">
              <div className="account-usage-row">
                <span>{cycleProgress.label}</span>
                <strong>
                  {cycleProgress.days !== null ? `${cycleProgress.days} days` : "N/A"}
                </strong>
              </div>
              <progress
                className="account-meter account-meter--slate"
                value={cycleProgress.percent}
                max={100}
                aria-label="Time left"
              />
            </div>
            {aiUsage && (
              <div className="account-usage-item">
                <div className="account-usage-row">
                  <span>AI assistant messages today</span>
                  <strong>{aiUsage.used} / {aiUsage.limit}</strong>
                </div>
                <progress
                  className="account-meter account-meter--accent"
                  value={aiUsage.used}
                  max={aiUsage.limit}
                  aria-label="AI messages used today"
                />
              </div>
            )}
          </div>

          <div className="account-plan-footer">
            <p>{activeFeatures.length} features enabled on your current plan.</p>
            <span>{status?.lastInvoiceStatus ? `Last invoice: ${status.lastInvoiceStatus}` : "Invoices are available in billing history."}</span>
          </div>
        </section>

        <section className="card account-workspace-card">
          <div className="account-section-head">
            <div>
              <p className="account-eyebrow">Onboarding</p>
              <h2>Integration configuration</h2>
            </div>
          </div>

          <p className="account-helper-copy">Only three fields are required here: CRM key, Sales source, and Hiring source.</p>

          <div className="account-onboarding-sections">
            <section className="account-onboarding-section">
              <h3 className="account-onboarding-title">CRM key</h3>
              <label className="account-field">
                <span>CRM key</span>
                <input
                  value={workspace.dedupKey}
                  onChange={(event) => setWorkspace((current) => ({ ...current, dedupKey: event.target.value }))}
                  placeholder="externalId"
                />
              </label>
            </section>

            <section className="account-onboarding-section">
              <h3 className="account-onboarding-title">Sales source</h3>
              <CustomSelect
                label="Sales source"
                value={onboardingIntegrations.salesSource}
                options={SALES_SOURCE_OPTIONS}
                placeholder="Select source"
                onChange={handleSalesSourceChange}
              />

              {(crmStatus.salesforce || crmStatus.hubspot) && onboardingIntegrations.salesSource !== (crmStatus.salesforce ? "salesforce" : "hubspot") && (
                <div className="account-crm-connection-status" style={{
                  marginTop: "1rem",
                  padding: "0.75rem 1rem",
                  borderRadius: "8px",
                  backgroundColor: "rgba(239, 68, 68, 0.05)",
                  border: "1px solid rgba(239, 68, 68, 0.2)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "1rem"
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
                    style={{
                      padding: "0.3rem 0.6rem",
                      borderRadius: "4px",
                      border: "1px solid #EF4444",
                      fontSize: "0.75rem",
                      fontWeight: 600,
                      cursor: "pointer",
                      backgroundColor: "transparent",
                      color: "#EF4444",
                      transition: "all 0.2s",
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = "rgba(239, 68, 68, 0.1)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = "transparent";
                    }}
                  >
                    Disconnect {crmStatus.salesforce ? "Salesforce" : "HubSpot"}
                  </button>
                </div>
              )}

              {(onboardingIntegrations.salesSource === "salesforce" || onboardingIntegrations.salesSource === "hubspot") && (
                <div className="account-crm-connection-status" style={{
                  marginTop: "1rem",
                  padding: "1rem",
                  borderRadius: "8px",
                  backgroundColor: "rgba(255, 255, 255, 0.03)",
                  border: "1px solid rgba(255, 255, 255, 0.05)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "1rem"
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                    {onboardingIntegrations.salesSource === "salesforce" ? (
                      <svg width="32" height="32" viewBox="0 0 24 24" fill="#00A1E0" xmlns="http://www.w3.org/2000/svg">
                        <path d="M19.1 11.2c-.3 0-.6.1-.8.2C17.6 9.2 15.5 8 13.1 8c-2.8 0-5.1 1.7-6 4.1-.3-.1-.6-.2-.9-.2-2.1 0-3.8 1.7-3.8 3.8s1.7 3.8 3.8 3.8h12.9c2 0 3.7-1.7 3.7-3.7-.1-2.1-1.7-3.8-3.7-3.8z" />
                      </svg>
                    ) : (
                      <svg width="32" height="32" viewBox="0 0 24 24" fill="#FF7A59" xmlns="http://www.w3.org/2000/svg">
                        <path d="M21.4 11.6c-.6 0-1.1.4-1.3.9l-2.4-.7c0-.2.1-.5.1-.8 0-2.4-2-4.4-4.4-4.4S9 8.6 9 11c0 .6.1 1.1.4 1.6l-1.5 2.1c-.5-.4-1.2-.6-1.9-.6-1.7 0-3 1.3-3 3s1.3 3 3 3 3-1.3 3-3c0-.3 0-.6-.1-.9l1.5-2.1c.5.3 1.1.5 1.7.5 1 0 1.9-.5 2.5-1.2l2.4.7c0 .2-.1.5-.1.8 0 2.4 2 4.4 4.4 4.4s4.4-2 4.4-4.4-2-4.2-4.4-4.2zm-12.4 7c0-.6.4-1 1-1s1 .4 1 1-.4 1-1 1-1-.4-1-1zm4.4-7.6c0-1.3 1.1-2.4 2.4-2.4s2.4 1.1 2.4 2.4-1.1 2.4-2.4 2.4-2.4-1.1-2.4-2.4zm8 3.6c0 1.3-1.1 2.4-2.4 2.4s-2.4-1.1-2.4-2.4 1.1-2.4 2.4-2.4 2.4 1.1 2.4 2.4z"/>
                      </svg>
                    )}
                    <div>
                      <h4 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 600, color: "#FFFFFF" }}>
                        {onboardingIntegrations.salesSource === "salesforce" ? "Salesforce" : "HubSpot"}
                      </h4>
                      <p style={{ margin: 0, fontSize: "0.8rem", color: crmStatus[onboardingIntegrations.salesSource] ? "#10B981" : "#9CA3AF" }}>
                        {checkingCrm ? "Checking status..." : crmStatus[onboardingIntegrations.salesSource] ? "Connected" : "Not connected"}
                      </p>
                    </div>
                  </div>
                  {!checkingCrm && (
                    crmStatus[onboardingIntegrations.salesSource] ? (
                      <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                        <span style={{ color: "#10B981", fontSize: "0.85rem", fontWeight: 600 }}>Active</span>
                        <button
                          type="button"
                          disabled={disconnecting !== null}
                          onClick={() => handleDisconnectCrm(onboardingIntegrations.salesSource)}
                          style={{
                            padding: "0.4rem 0.8rem",
                            borderRadius: "6px",
                            border: "1px solid #EF4444",
                            fontSize: "0.8rem",
                            fontWeight: 600,
                            cursor: "pointer",
                            backgroundColor: "transparent",
                            color: "#EF4444",
                            transition: "all 0.2s",
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor = "rgba(239, 68, 68, 0.1)";
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = "transparent";
                          }}
                        >
                          {disconnecting === onboardingIntegrations.salesSource ? "Disconnecting..." : "Disconnect"}
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
                        <button
                          type="button"
                          disabled={
                            (onboardingIntegrations.salesSource === "salesforce" && crmStatus.hubspot) ||
                            (onboardingIntegrations.salesSource === "hubspot" && crmStatus.salesforce)
                          }
                          onClick={() => {
                            if (!tenantId) return;
                            const salesPayload = getOnboardingStepPayload(onboardingStatus, "sales-required");
                            const hasGoogleSheets = !!asTrimmedString(salesPayload.googleSheetsLink) || !!onboardingIntegrations.salesGoogleSheetsLink.trim();
                            if (hasGoogleSheets) {
                              const providerName = onboardingIntegrations.salesSource === "salesforce" ? "Salesforce" : "HubSpot";
                              const confirmed = window.confirm(
                                `As soon as you connect to ${providerName}, your data from the Google Sheets or anything else is going to be deleted from the database. Do you want to proceed?`
                              );
                              if (!confirmed) {
                                return;
                              }
                            }
                            window.location.href = `${API_BASE}/integrations/${onboardingIntegrations.salesSource}/authorize?tenantId=${tenantId}&redirectPath=/billing`;
                          }}
                          style={{
                            padding: "0.5rem 1rem",
                            borderRadius: "6px",
                            border: "none",
                            fontSize: "0.85rem",
                            fontWeight: 600,
                            cursor: "pointer",
                            backgroundColor: (
                              (onboardingIntegrations.salesSource === "salesforce" && crmStatus.hubspot) ||
                              (onboardingIntegrations.salesSource === "hubspot" && crmStatus.salesforce)
                            ) ? "#4B5563" : (onboardingIntegrations.salesSource === "salesforce" ? "#00A1E0" : "#FF7A59"),
                            color: "#FFFFFF",
                            opacity: (
                              (onboardingIntegrations.salesSource === "salesforce" && crmStatus.hubspot) ||
                              (onboardingIntegrations.salesSource === "hubspot" && crmStatus.salesforce)
                            ) ? 0.5 : 1,
                          }}
                        >
                          Connect
                        </button>
                        {onboardingIntegrations.salesSource === "salesforce" && crmStatus.hubspot && (
                          <span style={{ color: "#EF4444", fontSize: "0.75rem", marginTop: "0.4rem" }}>
                            Disconnect HubSpot first.
                          </span>
                        )}
                        {onboardingIntegrations.salesSource === "hubspot" && crmStatus.salesforce && (
                          <span style={{ color: "#EF4444", fontSize: "0.75rem", marginTop: "0.4rem" }}>
                            Disconnect Salesforce first.
                          </span>
                        )}
                      </div>
                    )
                  )}
                </div>
              )}

              {showSalesGoogleSheetsLink && (
                <div>
                  <label className="account-field">
                    <span>Sales Google Sheets link</span>
                    <input
                      type="url"
                      disabled={crmStatus.salesforce || crmStatus.hubspot}
                      value={onboardingIntegrations.salesGoogleSheetsLink}
                      onChange={(event) => handleOnboardingField("salesGoogleSheetsLink", event.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/..."
                      style={{
                        opacity: (crmStatus.salesforce || crmStatus.hubspot) ? 0.5 : 1,
                        cursor: (crmStatus.salesforce || crmStatus.hubspot) ? "not-allowed" : "text",
                      }}
                    />
                  </label>
                  {(crmStatus.salesforce || crmStatus.hubspot) && (
                    <p style={{ color: "#EF4444", fontSize: "0.75rem", marginTop: "0.4rem", marginLeft: "0.5rem" }}>
                      Disconnect {crmStatus.salesforce ? "Salesforce" : "HubSpot"} first to edit Google Sheets configuration.
                    </p>
                  )}
                </div>
              )}

              {showSalesExternalId && (
                <div>
                  <label className="account-field">
                    <span>Sales source record ID</span>
                    <input
                      disabled={crmStatus.salesforce || crmStatus.hubspot}
                      value={onboardingIntegrations.salesExternalId}
                      onChange={(event) => handleOnboardingField("salesExternalId", event.target.value)}
                      placeholder="Sales record external ID"
                      style={{
                        opacity: (crmStatus.salesforce || crmStatus.hubspot) ? 0.5 : 1,
                        cursor: (crmStatus.salesforce || crmStatus.hubspot) ? "not-allowed" : "text",
                      }}
                    />
                  </label>
                  {(crmStatus.salesforce || crmStatus.hubspot) && (
                    <p style={{ color: "#EF4444", fontSize: "0.75rem", marginTop: "0.4rem", marginLeft: "0.5rem" }}>
                      Disconnect {crmStatus.salesforce ? "Salesforce" : "HubSpot"} first to edit record configuration.
                    </p>
                  )}
                </div>
              )}

              {onboardingIntegrations.salesSource === "csv-excel" && (
                <label className="account-field">
                  <span>Upload sales file (CSV or Excel)</span>
                  <input
                    type="file"
                    accept=".csv,.xlsx,.xls"
                    onChange={(event: ChangeEvent<HTMLInputElement>) =>
                      setSalesUploadFile(event.target.files?.[0] ?? null)
                    }
                  />
                  {salesUploadFile && (
                    <small>{salesUploadFile.name} ({(salesUploadFile.size / 1024).toFixed(1)} KB)</small>
                  )}
                </label>
              )}
            </section>

            <section className="account-onboarding-section">
              <h3 className="account-onboarding-title">Hiring source</h3>
              <CustomSelect
                label="Hiring source"
                value={onboardingIntegrations.hiringSource}
                options={HIRING_SOURCE_OPTIONS}
                placeholder="Select source"
                onChange={handleHiringSourceChange}
              />

              {showHiringCsvLink && (
                <label className="account-field">
                  <span>Hiring CSV link</span>
                  <input
                    type="url"
                    value={onboardingIntegrations.hiringCsvLink}
                    onChange={(event) => handleOnboardingField("hiringCsvLink", event.target.value)}
                    placeholder="https://example.com/candidates.csv"
                  />
                </label>
              )}

              {showHiringGoogleSheetsLink && (
                <label className="account-field">
                  <span>Hiring Google Sheets link</span>
                  <input
                    type="url"
                    value={onboardingIntegrations.hiringGoogleSheetsLink}
                    onChange={(event) => handleOnboardingField("hiringGoogleSheetsLink", event.target.value)}
                    placeholder="https://docs.google.com/spreadsheets/..."
                  />
                </label>
              )}

              {showHiringExternalId && (
                <label className="account-field">
                  <span>Hiring source ID or link</span>
                  <input
                    value={onboardingIntegrations.hiringExternalId}
                    onChange={(event) => handleOnboardingField("hiringExternalId", event.target.value)}
                    placeholder="Hiring source ID or URL"
                  />
                </label>
              )}
            </section>
          </div>
        </section>
      </div>

      <section className="card account-team-card">
        <div className="account-section-head">
          <div>
            <p className="account-eyebrow">Team</p>
            <h2>Members in your workspace</h2>
          </div>
          <button className="account-secondary-button" type="button" onClick={() => void handleInviteMember()} disabled={inviteBusy}>
            + Invite member
          </button>
        </div>

        {teamMembers.length === 0 ? (
          <p className="empty-state">No team member added yet. Invite someone to get started.</p>
        ) : (
          <div className="account-team-list">
            {teamMembers.map((member) => (
              <div className="account-team-row" key={member.id}>
                <div className={`account-member-avatar account-member-avatar--${member.accent}`}>{member.initials}</div>
                <div className="account-team-copy">
                  <strong>{member.name}</strong>
                  <p>{member.email}</p>
                  <span>{member.status}</span>
                </div>
                <span className={`account-role-pill account-role-pill--${member.role.toLowerCase()}`}>{member.role}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card account-danger-card">
        <div className="account-section-head account-section-head--danger">
          <div>
            <p className="account-eyebrow">Danger zone</p>
            <h2>Account actions</h2>
          </div>
        </div>

        <div className="account-danger-list">
          <div className="account-danger-row">
            <div>
              <strong>Sign out</strong>
              <p>End your current session and return to the login screen.</p>
            </div>
            <button className="account-secondary-button" type="button" onClick={handleLogout}>
              Sign out
            </button>
          </div>
          <div className="account-danger-row">
            <div>
              <strong>Export all data</strong>
              <p>Download a full export of your workspace data as JSON and Excel</p>
            </div>
            <button className="account-secondary-button" type="button" onClick={() => void handleExportData()}>
              Export data
            </button>
          </div>
          <div className="account-danger-row">
            <div>
              <strong>Delete account</strong>
              <p>Permanently remove your account and all workspace data. This cannot be undone.</p>
            </div>
            <button className="account-danger-button" type="button" onClick={handleDeleteAccount}>
              Delete account
            </button>
          </div>
        </div>
      </section>

      {inviteModalOpen && (
        <div className="custom-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="invite-modal-title">
          <div className="custom-modal-card">
            <h3 className="modal-title" id="invite-modal-title">Invite Team Member</h3>
            <p className="modal-desc">Send an email invitation to add a member to your ZitBoard workspace.</p>
            <div className="modal-form">
              <label className="account-field">
                <span>Email Address</span>
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="name@company.com"
                  required
                />
              </label>
              <label className="account-field">
                <span>Full Name (Optional)</span>
                <input
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="Jane Doe"
                />
              </label>
            </div>
            <div className="modal-actions">
              <button
                className="account-secondary-button"
                type="button"
                onClick={() => {
                  setInviteModalOpen(false);
                  setInviteEmail("");
                  setInviteName("");
                }}
                disabled={inviteBusy}
              >
                Cancel
              </button>
              <button
                className="account-save-button"
                style={{ margin: 0 }}
                type="button"
                onClick={() => void submitInviteMember(inviteEmail, inviteName)}
                disabled={inviteBusy || !inviteEmail.trim()}
              >
                {inviteBusy ? "Inviting..." : "Send Invite"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
