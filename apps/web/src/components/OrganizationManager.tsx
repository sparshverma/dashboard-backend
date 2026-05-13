"use client";

import { useEffect, useRef, useState } from "react";
import { API_BASE, fetchWithAuth } from "../lib/auth";

type Member = {
  id: string;
  userId: string;
  email: string;
  fullName: string;
  role: string;
};

type OrgInfo = {
  id?: string;
  tenantId: string;
  name: string;
  createdAt?: string;
  members: Member[];
};

function MemberAvatar({ name }: { name: string }) {
  const parts = name.trim().split(" ").filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`
      : name.slice(0, 2);
  return (
    <span className="org-avatar" aria-hidden="true">
      {initials.toUpperCase()}
    </span>
  );
}

export function OrganizationManager() {
  const [org, setOrg] = useState<OrgInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [orgName, setOrgName] = useState("");
  const [nameSaving, setNameSaving] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "member">("member");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchWithAuth(`${API_BASE}/organization`, {});
      if (!res.ok) throw new Error("Failed to load organization");
      const data = (await res.json()) as OrgInfo;
      setOrg(data);
      setOrgName(data.name);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  useEffect(() => {
    if (editingName) nameInputRef.current?.focus();
  }, [editingName]);

  async function saveOrgName() {
    setNameSaving(true);
    try {
      await fetchWithAuth(`${API_BASE}/organization`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: orgName }),
      });
      await load();
      setEditingName(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setNameSaving(false);
    }
  }

  async function inviteMember() {
    if (!inviteEmail.trim() || !inviteName.trim()) return;
    setInviteBusy(true);
    try {
      const res = await fetchWithAuth(`${API_BASE}/organization/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: inviteEmail, fullName: inviteName, role: inviteRole }),
      });
      if (!res.ok) throw new Error("Failed to invite member");
      setInviteEmail("");
      setInviteName("");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setInviteBusy(false);
    }
  }

  async function updateRole(membershipId: string, role: string) {
    try {
      await fetchWithAuth(`${API_BASE}/organization/members/${membershipId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function removeMember(membershipId: string) {
    if (!confirm("Remove this member from the organization?")) return;
    try {
      await fetchWithAuth(`${API_BASE}/organization/members/${membershipId}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function copyTenantId() {
    if (!org?.tenantId) return;
    void navigator.clipboard.writeText(org.tenantId).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  if (loading) {
    return (
      <div className="org-shell">
        <div className="loading-skeleton">
          <div className="skeleton-block org-skeleton-header" />
          <div className="skeleton-row">
            <div className="skeleton-block org-skeleton-body" />
            <div className="skeleton-block org-skeleton-body" />
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="org-shell">
        <section className="card error-card" role="alert">
          <p>{error}</p>
          <button className="account-secondary-button" onClick={() => void load()}>Retry</button>
        </section>
      </div>
    );
  }

  const members = org?.members ?? [];

  return (
    <div className="org-shell">

      {/* ── Header ── */}
      <header className="org-header card">
        <div className="org-header-left">
          <p className="org-eyebrow">Organization</p>

          {editingName ? (
            <div className="org-name-edit-row">
              <input
                ref={nameInputRef}
                className="org-name-input"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void saveOrgName();
                  if (e.key === "Escape") { setOrgName(org?.name ?? ""); setEditingName(false); }
                }}
                aria-label="Organization name"
              />
              <button className="org-name-save" onClick={() => void saveOrgName()} disabled={nameSaving}>
                {nameSaving ? "Saving…" : "Save"}
              </button>
              <button
                className="org-name-cancel"
                onClick={() => { setOrgName(org?.name ?? ""); setEditingName(false); }}
              >
                Cancel
              </button>
            </div>
          ) : (
            <div className="org-name-row">
              <h1 className="org-name">{org?.name}</h1>
              <button className="org-edit-btn" onClick={() => setEditingName(true)} aria-label="Edit organization name">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                  <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                </svg>
              </button>
            </div>
          )}

          <button className="org-tenant-chip" onClick={copyTenantId} aria-label="Copy tenant ID">
            <span className="org-tenant-label">Tenant ID</span>
            <span className="org-tenant-value">{org?.tenantId}</span>
            {copied ? (
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            ) : (
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
            )}
          </button>
        </div>

        <div className="org-header-stat">
          <span className="org-stat-num">{members.length}</span>
          <span className="org-stat-label">Member{members.length !== 1 ? "s" : ""}</span>
        </div>
      </header>

      {/* ── Body grid ── */}
      <div className="org-body-grid">

        {/* Invite */}
        <section className="card org-invite-card" aria-label="Invite a new member">
          <div className="org-card-head">
            <span className="org-icon-wrap org-icon-wrap--teal" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <line x1="19" y1="8" x2="19" y2="14" />
                <line x1="22" y1="11" x2="16" y2="11" />
              </svg>
            </span>
            <div>
              <h2 className="org-card-title">Invite member</h2>
              <p className="org-card-sub">Add a teammate to your workspace</p>
            </div>
          </div>

          <div className="org-form-fields">
            <label className="org-field">
              <span>Full name</span>
              <input
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="Jane Smith"
              />
            </label>
            <label className="org-field">
              <span>Email address</span>
              <input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="jane@example.com"
              />
            </label>
            <div className="org-field">
              <span className="org-field-label">Role</span>
              <div className="org-role-toggle" role="group" aria-label="Select role">
                <button
                  type="button"
                  className={`org-role-btn${inviteRole === "member" ? " org-role-btn--on" : ""}`}
                  onClick={() => setInviteRole("member")}
                >
                  Member
                </button>
                <button
                  type="button"
                  className={`org-role-btn${inviteRole === "admin" ? " org-role-btn--on" : ""}`}
                  onClick={() => setInviteRole("admin")}
                >
                  Admin
                </button>
              </div>
            </div>
          </div>

          <button
            className="org-invite-btn"
            onClick={() => void inviteMember()}
            disabled={inviteBusy || !inviteEmail.trim() || !inviteName.trim()}
          >
            {inviteBusy ? "Sending…" : "Send invite"}
          </button>
        </section>

        {/* Members */}
        <section className="card org-members-card" aria-label="Organization members">
          <div className="org-card-head">
            <span className="org-icon-wrap org-icon-wrap--purple" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
            </span>
            <div>
              <h2 className="org-card-title">Members</h2>
              <p className="org-card-sub">{members.length} person{members.length !== 1 ? "s" : ""} in this workspace</p>
            </div>
          </div>

          {members.length === 0 ? (
            <div className="org-empty">
              <p>No members yet — invite someone to get started.</p>
            </div>
          ) : (
            <ul className="org-member-list" role="list">
              {members.map((m) => (
                <li key={m.id} className="org-member-row">
                  <MemberAvatar name={m.fullName || m.email} />
                  <div className="org-member-info">
                    <strong>{m.fullName || "—"}</strong>
                    <span>{m.email}</span>
                  </div>
                  <select
                    value={m.role}
                    onChange={(e) => void updateRole(m.id, e.target.value)}
                    className="org-role-select"
                    aria-label={`Role for ${m.fullName}`}
                  >
                    <option value="member">Member</option>
                    <option value="admin">Admin</option>
                    <option value="owner">Owner</option>
                  </select>
                  <button
                    className="org-remove-btn"
                    onClick={() => void removeMember(m.id)}
                    aria-label={`Remove ${m.fullName}`}
                    title="Remove member"
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <polyline points="3 6 5 6 21 6" />
                      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                      <path d="M10 11v6M14 11v6" />
                      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
