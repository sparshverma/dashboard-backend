"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import Image from "next/image";
import * as XLSX from "xlsx";
import { API_BASE, fetchWithAuth } from "../lib/auth";

const TENANT = process.env.NEXT_PUBLIC_DEFAULT_TENANT || "demo-tenant";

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

type ProfileDraft = {
  firstName: string;
  lastName: string;
  displayName: string;
  jobTitle: string;
  email: string;
  phone: string;
  location: string;
  timezone: string;
};

type NotificationDraft = {
  dealUpdates: boolean;
  taskReminders: boolean;
  weeklyDigest: boolean;
  teamActivity: boolean;
  productUpdates: boolean;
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

type UsageItem = {
  label: string;
  value: string;
  percent: number;
  accentClass: "accent" | "amber" | "rose" | "emerald";
};

const PLAN_OPTIONS = [
  { tier: "free", label: "Free", price: "$0/mo", features: ["Basic dashboard access"], inviteLimit: 5, memberLimit: 5 },
  { tier: "starter", label: "Starter", price: "$29/mo", features: ["AI Recommendations"], inviteLimit: 10, memberLimit: 10 },
  { tier: "pro", label: "Pro", price: "$99/mo", features: ["AI Recommendations", "Advanced Analytics", "Plugin Config"], inviteLimit: 25, memberLimit: 25 },
  { tier: "enterprise", label: "Enterprise", price: "$299/mo", features: ["All features", "Member management", "CSV/PDF export"], inviteLimit: 100, memberLimit: 100 },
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
  phone: "+91 98765 43210",
  location: "Mumbai, India",
  timezone: "Asia/Kolkata (IST, UTC+05:30)",
};

const ACCENT_PALETTE = ["teal", "blue", "violet", "amber", "emerald", "rose", "stone"] as const;

const DEFAULT_NOTIFICATIONS: NotificationDraft = {
  dealUpdates: true,
  taskReminders: true,
  weeklyDigest: true,
  teamActivity: false,
  productUpdates: false,
};


const STORAGE_KEYS = {
  notifications: "zitboard-notification-draft",
  avatar: "zitboard-profile-avatar",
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
  if (!value) return "N/A";
  return new Date(value).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatDateTime(value?: string | null) {
  if (!value) return "N/A";
  return new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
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

function buildUsageSummary(teamSize: number, inviteLimit: number): UsageItem[] {
  return [
    { label: "Contacts", value: "2,340 / 5,000", percent: 47, accentClass: "accent" },
    { label: "Storage", value: "7.2 GB / 10 GB", percent: 72, accentClass: "amber" },
    { label: "API calls (this month)", value: "9,810 / 10,000", percent: 98, accentClass: "rose" },
    { label: "Team seats", value: `${teamSize} / ${inviteLimit}`, percent: Math.min(100, Math.round((teamSize / Math.max(inviteLimit, 1)) * 100)), accentClass: "emerald" },
  ];
}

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
  const [notifications, setNotifications] = useState<NotificationDraft>(DEFAULT_NOTIFICATIONS);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [currentRole, setCurrentRole] = useState<"owner" | "admin" | "member">("member");
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  async function loadInitial() {
    setLoading(true);
    setError(null);

    try {
      const [statusRes, entitlementsRes, meRes, onboardingRes, organizationRes] = await Promise.all([
        fetchWithAuth(`${API_BASE}/billing/status`, {}, TENANT),
        fetchWithAuth(`${API_BASE}/billing/entitlements`, {}, TENANT),
        fetchWithAuth(`${API_BASE}/auth/me`, {}, TENANT),
        fetchWithAuth(`${API_BASE}/onboarding/status`, {}, TENANT),
        fetchWithAuth(`${API_BASE}/organization`, {}, TENANT),
      ]);

      if (!statusRes.ok || !entitlementsRes.ok) {
        throw new Error("Unable to load profile details");
      }

      setStatus((await statusRes.json()) as BillingStatus);
      setEntitlements((await entitlementsRes.json()) as BillingEntitlements);

      const me = meRes.ok ? (await meRes.json()) as AuthMeResponse : null;
      const onboarding = onboardingRes.ok ? (await onboardingRes.json()) as OnboardingStatusResponse : null;
      const org = organizationRes.ok ? (await organizationRes.json()) as OrganizationResponse : null;
      const workspaceDetails = extractWorkspaceDetails(onboarding);
      const storedNotifications = readStoredValue<Partial<NotificationDraft>>(STORAGE_KEYS.notifications, {});

      setOrganization(org);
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
      setNotifications({ ...DEFAULT_NOTIFICATIONS, ...storedNotifications });
      setAvatarPreview(readStoredValue<string | null>(STORAGE_KEYS.avatar, null));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadInitial();
  }, []);

  const plan = useMemo(() => getPlanOption(status?.tier), [status?.tier]);
  const renewalLabel = status?.currentPeriodEnd ? formatDate(status.currentPeriodEnd) : "May 8, 2026";
  const planLabel = status?.plan || `${plan.label} Plan`;
  const inviteLimit = entitlements?.inviteLimit ?? plan.inviteLimit;
  const usageSummary = useMemo(() => buildUsageSummary(teamMembers.length, inviteLimit), [inviteLimit, teamMembers.length]);

  const activeFeatures = entitlements?.features ?? [];
  const hasDunning = Boolean(status?.dunningStatus);

  async function handleCancel() {
    setActionBusy(true);
    try {
      await fetchWithAuth(`${API_BASE}/billing/cancel`, { method: "POST" }, TENANT);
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
      await fetchWithAuth(`${API_BASE}/billing/resume`, { method: "POST" }, TENANT);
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
      const res = await fetchWithAuth(`${API_BASE}/billing/portal`, { method: "POST" }, TENANT);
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
    const res = await fetchWithAuth(`${API_BASE}/organization`, {}, TENANT);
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
        fetchWithAuth(`${API_BASE}/billing/status`, {}, TENANT),
        fetchWithAuth(`${API_BASE}/billing/entitlements`, {}, TENANT),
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

  function handleAvatarSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const preview = typeof reader.result === "string" ? reader.result : null;
      setAvatarPreview(preview);
    };
    reader.readAsDataURL(file);
  }

  function handleProfileField<K extends keyof ProfileDraft>(field: K, value: ProfileDraft[K]) {
    if (field === "timezone") {
      setWorkspace((current) => ({ ...current, timezone: value as string }));
    }
    setProfile((current) => ({ ...current, [field]: value }));
  }

  function toggleNotification<K extends keyof NotificationDraft>(field: K) {
    setNotifications((current) => ({ ...current, [field]: !current[field] }));
  }

  async function handleInviteMember() {
    const email = window.prompt("Enter the invitee email address")?.trim();
    if (!email) return;

    const fullName = window.prompt("Enter the invitee full name")?.trim() || email.split("@")[0];

    setInviteBusy(true);
    try {
      const res = await fetchWithAuth(
        `${API_BASE}/organization/members`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, fullName, role: "member" }),
        },
        TENANT,
      );

      if (!res.ok) {
        throw new Error("Failed to invite member");
      }

      await loadOrganization();
      setBannerMessage(`${fullName} invited to the workspace.`);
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
    const payload = {
      profile,
      workspace,
      notifications,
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
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(teamMembers), "Team");
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([notifications]), "Notifications");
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

  function handleDeleteAccount() {
    if (!window.confirm("Delete account? This should eventually require a second confirmation and server-side deletion.")) {
      return;
    }
    setBannerMessage("Delete account UI is staged. Wire the destructive endpoint next.");
  }

  async function handleSave() {
    setSaveState("saving");
    saveStoredValue(STORAGE_KEYS.notifications, notifications);
    saveStoredValue(STORAGE_KEYS.avatar, avatarPreview);
    try {
      const res = await fetchWithAuth(
        `${API_BASE}/onboarding/step`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            stepKey: "common-workspace",
            payload: {
              organizationName: workspace.organizationName,
              firstName: profile.firstName.trim(),
              lastName: profile.lastName.trim(),
              displayName: profile.displayName.trim(),
              location: profile.location.trim(),
              timezone: profile.timezone.trim(),
            },
          }),
        },
        TENANT,
      );

      if (!res.ok) {
        throw new Error("Failed to save profile details");
      }

      setWorkspace((current) => ({
        ...current,
        firstName: profile.firstName.trim(),
        lastName: profile.lastName.trim(),
        displayName: profile.displayName.trim(),
        location: profile.location.trim(),
        timezone: profile.timezone.trim(),
      }));

      setBannerMessage("Profile details saved to the database.");
      setSaveState("saved");
      window.setTimeout(() => setSaveState("idle"), 2200);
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
            <h2>Your public-facing profile across ZitBoard</h2>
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
              <span className={`account-role-pill account-role-pill--${currentRole}`}>{currentRole.toUpperCase()}</span>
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
            <span>Phone</span>
            <input value={profile.phone} onChange={(event) => handleProfileField("phone", event.target.value)} />
          </label>
          <label className="account-field">
            <span>Location</span>
            <input value={profile.location} onChange={(event) => handleProfileField("location", event.target.value)} />
          </label>
          <label className="account-field">
            <span>Timezone</span>
            <select value={profile.timezone} onChange={(event) => handleProfileField("timezone", event.target.value)}>
              {TIMEZONES.map((timezone) => (
                <option key={timezone} value={timezone}>
                  {timezone}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <div className="account-two-column-grid">
        <section className="card account-plan-card">
          <div className="account-section-head">
            <div>
              <p className="account-eyebrow">Plan &amp; usage</p>
              <h2>Current billing cycle</h2>
            </div>
            <button className="account-secondary-button" type="button" onClick={handlePortal} disabled={actionBusy}>
              Upgrade
            </button>
          </div>

          <div className="account-plan-summary">
            <div>
              <p className="account-plan-title">{planLabel}</p>
              <p className="account-plan-meta">
                Renews {renewalLabel} · {plan.price}
              </p>
            </div>
            <span className="account-plan-badge">{plan.label.toUpperCase()}</span>
          </div>

          <div className="account-plan-details">
            <div>
              <span>Invites included</span>
              <strong>{inviteLimit}</strong>
            </div>
            <div>
              <span>Plan features</span>
              <strong>{plan.features.join(" · ")}</strong>
            </div>
          </div>

          <div className="account-usage-list">
            {usageSummary.map((usage) => (
              <div className="account-usage-item" key={usage.label}>
                <div className="account-usage-row">
                  <span>{usage.label}</span>
                  <strong>{usage.value}</strong>
                </div>
                <progress className={`account-meter account-meter--${usage.accentClass}`} value={usage.percent} max={100} aria-label={`${usage.label} usage`} />
              </div>
            ))}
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
              <h2>Workspace details from setup</h2>
            </div>
          </div>

          <div className="account-summary-list">
            <div className="account-summary-row">
              <div>
                <strong>Organization</strong>
                <p>{workspace.organizationName}</p>
              </div>
              <span className="account-session-pill">Synced</span>
            </div>
            <div className="account-summary-row">
              <div>
                <strong>Timezone</strong>
                <p>{workspace.timezone}</p>
              </div>
              <span className="account-session-pill">From onboarding</span>
            </div>
            <div className="account-summary-row">
              <div>
                <strong>CRM dedup key</strong>
                <p>{workspace.dedupKey}</p>
              </div>
              <span className="account-session-pill">Linked</span>
            </div>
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

      <section className="card account-notification-card">
        <div className="account-section-head">
          <div>
            <p className="account-eyebrow">Notifications</p>
            <h2>Communication preferences</h2>
          </div>
        </div>

        <div className="account-toggle-list">
          <div className="account-toggle-row">
            <div>
              <strong>Deal updates</strong>
              <p>Stage changes, new comments</p>
            </div>
            <button type="button" className={`account-switch ${notifications.dealUpdates ? "is-on" : ""}`} onClick={() => toggleNotification("dealUpdates")} aria-label={`Deal updates ${notifications.dealUpdates ? "enabled" : "disabled"}`} title="Toggle deal updates">
              <span />
            </button>
          </div>
          <div className="account-toggle-row">
            <div>
              <strong>Task reminders</strong>
              <p>Due dates and overdue</p>
            </div>
            <button type="button" className={`account-switch ${notifications.taskReminders ? "is-on" : ""}`} onClick={() => toggleNotification("taskReminders")} aria-label={`Task reminders ${notifications.taskReminders ? "enabled" : "disabled"}`} title="Toggle task reminders">
              <span />
            </button>
          </div>
          <div className="account-toggle-row">
            <div>
              <strong>Weekly digest</strong>
              <p>Performance summary email</p>
            </div>
            <button type="button" className={`account-switch ${notifications.weeklyDigest ? "is-on" : ""}`} onClick={() => toggleNotification("weeklyDigest")} aria-label={`Weekly digest ${notifications.weeklyDigest ? "enabled" : "disabled"}`} title="Toggle weekly digest">
              <span />
            </button>
          </div>
          <div className="account-toggle-row">
            <div>
              <strong>Team activity</strong>
              <p>When members take actions</p>
            </div>
            <button type="button" className={`account-switch ${notifications.teamActivity ? "is-on" : ""}`} onClick={() => toggleNotification("teamActivity")} aria-label={`Team activity ${notifications.teamActivity ? "enabled" : "disabled"}`} title="Toggle team activity">
              <span />
            </button>
          </div>
          <div className="account-toggle-row">
            <div>
              <strong>Product updates</strong>
              <p>New features &amp; changelog</p>
            </div>
            <button type="button" className={`account-switch ${notifications.productUpdates ? "is-on" : ""}`} onClick={() => toggleNotification("productUpdates")} aria-label={`Product updates ${notifications.productUpdates ? "enabled" : "disabled"}`} title="Toggle product updates">
              <span />
            </button>
          </div>
        </div>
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
    </div>
  );
}
