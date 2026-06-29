"use client";

import React, { useEffect, useState } from "react";
import { API_BASE, ensureSessionProfile, rememberIssuedSession } from "../../../lib/auth";
import { supabase } from "../../../lib/supabase";

const CALLBACK_TIMEOUT_MS = 12000;
const SIGNUP_TENANT_MAP_STORAGE_KEY = "zitboard_signup_tenant_map";

function normalizeApiBase(rawBase: string): string {
  const trimmed = rawBase.replace(/\/+$/, "");
  return trimmed.endsWith("/api") ? trimmed : `${trimmed}/api`;
}

function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  return fetch(url, { ...init, signal: controller.signal }).finally(() => clearTimeout(timeout));
}

function rememberTenantForEmail(email: string, tenantId: string) {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !tenantId) {
    return;
  }

  try {
    const currentMap = JSON.parse(window.localStorage.getItem(SIGNUP_TENANT_MAP_STORAGE_KEY) || "{}") as Record<string, string>;
    currentMap[normalizedEmail] = tenantId;
    window.localStorage.setItem(SIGNUP_TENANT_MAP_STORAGE_KEY, JSON.stringify(currentMap));
  } catch {
    // Ignore storage failures; the auth session is already established.
  }
}

export default function AuthCallbackPage() {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    async function completeSignIn() {
      const params = new URLSearchParams(window.location.search);
      const isSignupFlow = params.get("signup") === "1";
      const returnTo = isSignupFlow ? "/onboarding" : params.get("returnTo") || "/";
      const apiBaseOverride = params.get("apiBase");
      const authApiBase = normalizeApiBase(apiBaseOverride || API_BASE);

      try {
        const supabaseError = params.get("error");
        if (supabaseError) {
          throw new Error(`Authentication failed: ${params.get("error_description") || supabaseError}`);
        }

        const supabaseCode = params.get("code");
        const bridgeToken = params.get("bridge_token");

        if (supabaseCode && !bridgeToken) {
          let session = (await supabase.auth.getSession()).data.session;
          if (!session) {
            const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(supabaseCode);
            if (exchangeError || !data.session) {
              throw new Error(exchangeError?.message || "Failed to exchange Supabase code for session");
            }
            session = data.session;
          }

          const response = await fetchWithTimeout(
            `${authApiBase}/auth/supabase-login`,
            {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                accessToken: session.access_token,
                tenantId: "app",
                role: "member",
              }),
            },
            CALLBACK_TIMEOUT_MS,
          );

          if (!response.ok) {
            throw new Error(`Supabase bridge failed with ${response.status}`);
          }

          const responseBody = (await response.json().catch(() => null)) as {
            accessToken?: string;
            refreshToken?: string;
            tokenType?: string;
            email?: string;
            fullName?: string;
            tenantId?: string;
            role?: string;
          } | null;

          rememberIssuedSession(responseBody);

          if (responseBody?.email && responseBody?.tenantId) {
            rememberTenantForEmail(responseBody.email, responseBody.tenantId);
          }

          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete("code");
          window.history.replaceState(null, "", cleanUrl.toString());

          const verifiedSession = await ensureSessionProfile(true);
          if (verifiedSession) {
            window.location.replace(returnTo);
            return;
          }

          throw new Error("Session verification failed after Supabase OAuth");
        }

        console.log("[Auth Callback] Starting sign-in flow", {
          hasBridgeToken: !!bridgeToken,
          hasWindowName: !!window.name,
          returnTo,
          authApiBase,
          fullUrl: window.location.href,
        });

        if (bridgeToken) {
          console.log("[Auth Callback] Step 1: Exchanging bridge token", { tokenPrefix: bridgeToken.substring(0, 8) + "..." });
          const response = await fetchWithTimeout(
            `${authApiBase}/auth/exchange-bridge-token/${encodeURIComponent(bridgeToken)}`,
            {
              method: "GET",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
            },
            CALLBACK_TIMEOUT_MS,
          );

          console.log("[Auth Callback] Step 2: Exchange response received", { status: response.status, ok: response.ok });

          if (!response.ok) {
            console.error("[Auth Callback] Bridge token exchange failed", { status: response.status });
            throw new Error(`Bridge token exchange failed with ${response.status}`);
          }

          const responseBody = (await response.json().catch((err) => {
            console.error("[Auth Callback] Failed to parse exchange response", err);
            return null;
          })) as {
            accessToken?: string;
            refreshToken?: string;
            tokenType?: string;
            email?: string;
            fullName?: string;
            tenantId?: string;
            role?: string;
          } | null;

          console.log("[Auth Callback] Step 3: Exchange successful", {
            hasEmail: !!responseBody?.email,
            hasTenantId: !!responseBody?.tenantId,
            tenantId: responseBody?.tenantId,
          });

          rememberIssuedSession(responseBody);

          if (responseBody?.email && responseBody?.tenantId) {
            rememberTenantForEmail(responseBody.email, responseBody.tenantId);
          }

          const cleanUrl = new URL(window.location.href);
          console.log("[Auth Callback] Step 4: Cleaning URL", { originalUrl: window.location.href, cleanUrl: cleanUrl.toString() });
          cleanUrl.searchParams.delete("bridge_token");
          cleanUrl.searchParams.delete("signup");
          window.history.replaceState(null, "", cleanUrl.toString());
          console.log("[Auth Callback] Step 5: URL cleaned, verifying session");

          const verifiedSession = await ensureSessionProfile(true);
          console.log("[Auth Callback] Step 6: Session verification result", { verified: !!verifiedSession, session: verifiedSession ? { email: verifiedSession.email, tenantId: verifiedSession.tenantId } : null });
          if (verifiedSession) {
            console.log("[Auth Callback] Step 7: Redirecting to", returnTo);
            window.location.replace(returnTo);
            return;
          }

          console.error("[Auth Callback] Session verification returned null - cookies may not be set correctly");
          throw new Error("Session verification failed after bridge token exchange");
        }

        if (window.name) {
          const payload = JSON.parse(window.name) as {
            supabaseAccessToken?: string;
            tenantId?: string;
            role?: "owner" | "admin" | "member";
            returnTo?: string;
          };

          if (payload.supabaseAccessToken) {
            const response = await fetchWithTimeout(
              `${authApiBase}/auth/supabase-login`,
              {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  accessToken: payload.supabaseAccessToken,
                  tenantId: payload.tenantId || "app",
                  role: payload.role || "admin",
                }),
              },
              CALLBACK_TIMEOUT_MS,
            );

            if (!response.ok) {
              throw new Error(`Supabase bridge failed with ${response.status}`);
            }

            const responseBody = (await response.json().catch(() => null)) as {
              accessToken?: string;
              refreshToken?: string;
              tokenType?: string;
              email?: string;
              fullName?: string;
              tenantId?: string;
              role?: string;
            } | null;

            rememberIssuedSession(responseBody);

            if (responseBody?.email && payload.tenantId) {
              rememberTenantForEmail(responseBody.email, payload.tenantId);
            }

            window.name = "";

            const verifiedSession = await ensureSessionProfile(true);
            if (verifiedSession) {
              window.location.replace(payload.returnTo || returnTo);
              return;
            }

            throw new Error("Session verification failed after Supabase bridge login");
          }
        }

        const verifiedSession = await ensureSessionProfile(true);
        if (verifiedSession) {
          window.location.replace(returnTo);
          return;
        }

        const response = await fetchWithTimeout(
          `${authApiBase}/auth/refresh`,
          {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          },
          CALLBACK_TIMEOUT_MS,
        );

        const landingUrl = process.env.NEXT_PUBLIC_LANDING_URL || "https://www.zitboard.dev";

        if (!response.ok) {
          window.location.replace(`${landingUrl}/login.html?reason=session_expired&returnTo=${encodeURIComponent(returnTo)}`);
          return;
        }

        const refreshedTokens = (await response.json().catch(() => null)) as {
          accessToken?: string;
          refreshToken?: string;
          tokenType?: string;
        } | null;
        rememberIssuedSession(refreshedTokens);

        const refreshedSession = await ensureSessionProfile(true);
        if (refreshedSession) {
          window.location.replace(returnTo);
          return;
        }

        window.location.replace(`${landingUrl}/login.html?reason=session_expired&returnTo=${encodeURIComponent(returnTo)}`);
        return;
      } catch (error) {
        window.name = "";
        setErrorMessage(error instanceof Error ? error.message : "Sign-in could not be completed.");
      }
    }

    void completeSignIn();
  }, []);

  if (errorMessage) {
    return (
      <div style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "100vh",
        fontFamily: "'Space Grotesk', -apple-system, BlinkMacSystemFont, sans-serif",
        backgroundColor: "var(--bg, #0f172a)",
        color: "var(--ink, #f8fafc)",
        padding: "2rem"
      }}>
        <div style={{
          padding: "3rem",
          borderRadius: "24px",
          background: "var(--card-bg, rgba(30, 41, 59, 0.7))",
          border: "1px solid var(--warn, #ef4444)",
          boxShadow: "0 20px 40px rgba(239, 68, 68, 0.1)",
          backdropFilter: "blur(12px)",
          textAlign: "center",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          maxWidth: "450px",
          width: "100%"
        }}>
          {/* Warning / Error Indicator */}
          <div style={{
            width: "48px",
            height: "48px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: "50%",
            backgroundColor: "rgba(239, 68, 68, 0.1)",
            color: "var(--warn, #ef4444)",
            fontSize: "1.5rem",
            fontWeight: "bold",
            marginBottom: "1.5rem"
          }}>
            !
          </div>
          <h2 style={{ fontSize: "1.5rem", fontWeight: "600", marginBottom: "0.5rem", color: "var(--ink, #f8fafc)" }}>
            Sign-in failed
          </h2>
          <p style={{ color: "var(--ink, #f8fafc)", opacity: 0.8, fontSize: "0.95rem", marginBottom: "1.5rem" }}>
            {errorMessage}
          </p>
          <p style={{ color: "var(--ink, #f8fafc)", opacity: 0.6, fontSize: "0.85rem", marginBottom: "1.5rem" }}>
            Please try signing in again. If this keeps happening, contact support with the time of failure.
          </p>
          <a href="/login" style={{
            display: "inline-block",
            padding: "0.75rem 1.5rem",
            borderRadius: "12px",
            background: "var(--accent, #2dd4bf)",
            color: "#0f172a",
            fontWeight: "600",
            fontSize: "0.95rem",
            textDecoration: "none",
            transition: "opacity 0.2s"
          }}>
            Back to Login
          </a>
        </div>
      </div>
    );
  }

  return (
    <div style={{
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      minHeight: "100vh",
      fontFamily: "'Space Grotesk', -apple-system, BlinkMacSystemFont, sans-serif",
      backgroundColor: "var(--bg, #0f172a)",
      color: "var(--ink, #f8fafc)",
      padding: "2rem"
    }}>
      <div style={{
        padding: "3rem",
        borderRadius: "24px",
        background: "var(--card-bg, rgba(30, 41, 59, 0.7))",
        border: "1px solid var(--line, rgba(248, 250, 252, 0.1))",
        boxShadow: "0 20px 40px rgba(0, 0, 0, 0.3)",
        backdropFilter: "blur(12px)",
        textAlign: "center",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        maxWidth: "400px",
        width: "100%"
      }}>
        {/* Animated Spin Loader */}
        <div className="spin" style={{
          width: "48px",
          height: "48px",
          border: "4px solid rgba(45, 212, 191, 0.1)",
          borderTop: "4px solid var(--accent, #2dd4bf)",
          borderRadius: "50%",
          marginBottom: "1.5rem"
        }} />
        <h2 style={{ fontSize: "1.5rem", fontWeight: "600", marginBottom: "0.5rem", color: "var(--ink, #f8fafc)" }}>
          Completing sign-in
        </h2>
        <p style={{ color: "var(--ink, #f8fafc)", opacity: 0.7, fontSize: "0.95rem" }}>
          Please wait while we secure your session and prepare your command center...
        </p>
      </div>
    </div>
  );
}
