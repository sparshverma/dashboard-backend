"use client";

import { useEffect } from "react";
import { API_BASE } from "../../../lib/auth";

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
  useEffect(() => {
    async function completeSignIn() {
      const params = new URLSearchParams(window.location.search);
      const returnTo = params.get("returnTo") || "/";
      const apiBaseOverride = params.get("apiBase");
      const authApiBase = normalizeApiBase(apiBaseOverride || API_BASE);

      if (window.name) {
        try {
          const payload = JSON.parse(window.name) as {
            supabaseAccessToken?: string;
            tenantId?: string;
            role?: "owner" | "admin" | "member";
            returnTo?: string;
            apiBase?: string;
            supabaseUrl?: string;
            supabaseAnonKey?: string;
          };

          if (payload.supabaseAccessToken) {
            const response = await fetchWithTimeout(
              `${normalizeApiBase(payload.apiBase || authApiBase)}/auth/supabase-login`,
              {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  accessToken: payload.supabaseAccessToken,
                  tenantId: payload.tenantId || "app",
                  role: payload.role || "admin",
                  supabaseUrl: payload.supabaseUrl,
                  supabaseAnonKey: payload.supabaseAnonKey,
                }),
              },
              CALLBACK_TIMEOUT_MS,
            );

            if (!response.ok) {
              throw new Error(`Supabase bridge failed with ${response.status}`);
            }

            const responseBody = (await response.json().catch(() => null)) as { email?: string } | null;
            if (responseBody?.email && payload.tenantId) {
              rememberTenantForEmail(responseBody.email, payload.tenantId);
            }
            window.name = "";
            window.location.replace(payload.returnTo || returnTo);
            return;
          }
        } catch {
          window.name = "";
        }
      }

      try {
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

        if (!response.ok) {
          throw new Error(`Refresh failed with ${response.status}`);
        }

        await response.json().catch(() => null);
        window.location.replace(returnTo);
      } catch {
        window.location.replace("/");
      }
    }

    void completeSignIn();
  }, []);

  return <p className="auth-callback-status">Completing sign-in...</p>;
}
