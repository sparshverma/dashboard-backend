"use client";

import React, { ReactNode, useEffect, useState } from "react";
import { API_BASE, clearSessionCache, ensureSessionProfile, hasIssuedSession, rememberIssuedSession } from "../lib/auth";
import { supabase } from "../lib/supabase";

const DEFAULT_TENANT = process.env.NEXT_PUBLIC_DEFAULT_TENANT || "app";
const DEV_LOGIN_TIMEOUT_MS = 12000;

export function AuthGate({ children }: { children: ReactNode }) {
  const [tenantId, setTenantId] = useState(DEFAULT_TENANT);
  const [email, setEmail] = useState("admin@example.com");
  const [fullName, setFullName] = useState("Demo Admin");
  const [role, setRole] = useState<"owner" | "admin" | "member">("admin");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [isMounted, setIsMounted] = useState(false);
  const [session, setSession] = useState<Awaited<ReturnType<typeof ensureSessionProfile>>>(null);
  const [sessionChecked, setSessionChecked] = useState(false);

  useEffect(() => {
    async function bootstrapSession() {
      setIsMounted(true);
      let activeSession = await ensureSessionProfile();

      if (!activeSession && hasIssuedSession()) {
        await new Promise((r) => setTimeout(r, 500));
        activeSession = await ensureSessionProfile(true);
      }

      if (activeSession) {
        setSession(activeSession);
      } else {
        if (!hasIssuedSession()) {
          clearSessionCache();
        }
        setSession(null);
      }

      setSessionChecked(true);
    }

    void bootstrapSession();
  }, []);

  if (!isMounted || !sessionChecked) return null;

  async function devLogin() {
    setBusy(true);
    setError(null);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DEV_LOGIN_TIMEOUT_MS);

    try {
      const res = await fetch(`${API_BASE}/auth/dev-login`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, fullName, tenantId, role }),
        signal: controller.signal,
      });

      if (!res.ok) {
        let details = "";
        try {
          const body = (await res.json()) as { message?: string | string[] };
          if (Array.isArray(body.message)) {
            details = body.message.join(", ");
          } else if (body.message) {
            details = body.message;
          }
        } catch {
          // Keep default message when body parsing fails.
        }

        throw new Error(details ? `Login failed (${res.status}): ${details}` : `Login failed with ${res.status}`);
      }

      const issuedSession = await res.json().catch(() => null);
      clearSessionCache();
      rememberIssuedSession(issuedSession || undefined);
      window.location.reload();
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        setError("Login request timed out. Please check backend availability and CORS settings.");
      } else {
        setError((e as Error).message);
      }
    } finally {
      clearTimeout(timeout);
      setBusy(false);
    }
  }

  const isProduction = process.env.NODE_ENV === "production"
    && process.env.NEXT_PUBLIC_ALLOW_DEV_LOGIN !== "true";

  async function signInWithProvider(provider: "google" | "azure" | "twitter") {
    setError(null);
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${window.location.origin}/auth/callback?returnTo=/`,
      },
    });
    if (oauthError) {
      setError(oauthError.message);
    }
  }

  if (session) {
    return <>{children}</>;
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <p className="kicker">Authentication</p>
        <h1>Sign in to your tenant workspace</h1>
        <p>Use Google OAuth for production or dev login while credentials are being wired.</p>

        <div className="auth-actions">
          <button
            className="oauth-link"
            onClick={() => void signInWithProvider("google")}
          >
            Continue with Google
          </button>
          <button
            className="oauth-link"
            onClick={() => void signInWithProvider("azure")}
          >
            Continue with Microsoft
          </button>
          <button
            className="oauth-link"
            onClick={() => void signInWithProvider("twitter")}
          >
            Continue with Twitter / X
          </button>
        </div>

        {!isProduction && (
          <>
            <div className="auth-divider">Developer Access</div>
            <label>
              Tenant ID
              <input value={tenantId} onChange={(e) => setTenantId(e.target.value)} />
            </label>
            <label>
              Email
              <input value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label>
              Full name
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </label>
            <label>
              Role
              <select value={role} onChange={(e) => setRole(e.target.value as "owner" | "admin" | "member")}>
                <option value="owner">owner</option>
                <option value="admin">admin</option>
                <option value="member">member</option>
              </select>
            </label>

            <button disabled={busy} onClick={devLogin}>{busy ? "Signing in..." : "Dev login"}</button>
            {error ? <p className="auth-error">{error}</p> : null}
          </>
        )}
      </section>
    </main>
  );
}
