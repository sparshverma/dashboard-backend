"use client";

import { useEffect, useState } from "react";
import { fetchWithAuth } from "../lib/auth";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
const TENANT = process.env.NEXT_PUBLIC_DEFAULT_TENANT || "demo-tenant";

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

export function OrganizationManager() {
  const [org, setOrg] = useState<OrgInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "member">("member");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [orgName, setOrgName] = useState("");

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchWithAuth(`${API_BASE}/organization`, {}, TENANT);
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

  async function updateOrgName() {
    try {
      await fetchWithAuth(`${API_BASE}/organization`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: orgName }),
      }, TENANT);
      await load();
    } catch (e) {
      setError((e as Error).message);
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
      }, TENANT);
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
      }, TENANT);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function removeMember(membershipId: string) {
    if (!confirm("Remove this member?")) return;
    try {
      await fetchWithAuth(`${API_BASE}/organization/members/${membershipId}`, { method: "DELETE" }, TENANT);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (loading) {
    return (
      <section aria-busy="true" aria-label="Loading organization">
        <div className="loading-skeleton">
          <div className="skeleton-block" style={{ height: "200px" }} />
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="card error-card" role="alert">
        <h3>Organization Error</h3>
        <p>{error}</p>
        <button onClick={() => void load()}>Retry</button>
      </section>
    );
  }

  return (
    <section aria-label="Organization management">
      <h2>Organization &amp; Members</h2>

      {/* Org Info */}
      <article className="card" style={{ marginBottom: "1rem" }}>
        <h3>Organization Details</h3>
        <div className="task-input-row">
          <label htmlFor="org-name" className="sr-only">Organization Name</label>
          <input
            id="org-name"
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            placeholder="Organization name"
            aria-label="Organization name"
          />
          <button onClick={() => void updateOrgName()}>Save</button>
        </div>
        <p style={{ fontSize: "0.85rem", color: "#5f6470", marginTop: "0.4rem" }}>
          Tenant ID: {org?.tenantId}
        </p>
      </article>

      {/* Invite Member */}
      <article className="card" style={{ marginBottom: "1rem" }}>
        <h3>Invite Member</h3>
        <div style={{ display: "grid", gap: "0.5rem" }}>
          <label>
            Email
            <input value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="user@example.com" type="email" />
          </label>
          <label>
            Full Name
            <input value={inviteName} onChange={(e) => setInviteName(e.target.value)} placeholder="Jane Smith" />
          </label>
          <label>
            Role
            <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as "admin" | "member")} aria-label="Member role">
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          <button onClick={() => void inviteMember()} disabled={inviteBusy}>
            {inviteBusy ? "Inviting..." : "Invite"}
          </button>
        </div>
      </article>

      {/* Members List */}
      <article className="card">
        <h3>Members ({org?.members.length ?? 0})</h3>
        {(org?.members ?? []).length === 0 ? (
          <p className="empty-state">No members yet. Invite someone above.</p>
        ) : (
          <table className="member-table" role="table" aria-label="Organization members">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Email</th>
                <th scope="col">Role</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(org?.members ?? []).map((m) => (
                <tr key={m.id}>
                  <td>{m.fullName}</td>
                  <td>{m.email}</td>
                  <td>
                    <span className="role-badge">{m.role}</span>
                  </td>
                  <td>
                    <select
                      value={m.role}
                      onChange={(e) => void updateRole(m.id, e.target.value)}
                      aria-label={`Change role for ${m.fullName}`}
                      style={{ marginRight: "0.4rem" }}
                    >
                      <option value="member">Member</option>
                      <option value="admin">Admin</option>
                    </select>
                    <button onClick={() => void removeMember(m.id)} style={{ background: "var(--warn)", fontSize: "0.8rem" }}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </article>
    </section>
  );
}
