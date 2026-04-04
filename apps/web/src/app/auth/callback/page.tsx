"use client";

import { useEffect } from "react";
import { API_BASE, saveTokens } from "../../../lib/auth";

const CALLBACK_TIMEOUT_MS = 12000;

function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  return fetch(url, { ...init, signal: controller.signal }).finally(() => clearTimeout(timeout));
}

export default function AuthCallbackPage() {
  useEffect(() => {
    async function completeSignIn() {
      const params = new URLSearchParams(window.location.search);
      const accessToken = params.get("accessToken");
      const refreshToken = params.get("refreshToken");
      const returnTo = params.get("returnTo") || "/";

      if (accessToken && refreshToken) {
        saveTokens(accessToken, refreshToken);
        window.location.replace(returnTo);
        return;
      }

      const supabaseAccessToken = params.get("supabaseAccessToken");
      const tenantId = params.get("tenantId") || "app";
      const role = (params.get("role") || "admin") as "owner" | "admin" | "member";

      if (!supabaseAccessToken) {
        window.location.replace("/");
        return;
      }

      try {
        const response = await fetchWithTimeout(
          `${API_BASE}/auth/supabase-login`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              accessToken: supabaseAccessToken,
              tenantId,
              role,
            }),
          },
          CALLBACK_TIMEOUT_MS,
        );

        if (!response.ok) {
          throw new Error(`Supabase bridge failed with ${response.status}`);
        }

        const tokens = (await response.json()) as { accessToken: string; refreshToken: string };
        saveTokens(tokens.accessToken, tokens.refreshToken);
        window.location.replace(returnTo);
      } catch {
        window.location.replace("/");
      }
    }

    void completeSignIn();
  }, []);

  return <p style={{ padding: "2rem" }}>Completing sign-in...</p>;
}
