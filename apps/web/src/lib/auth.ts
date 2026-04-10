export type SessionProfile = {
  exp?: number;
  email?: string;
  fullName?: string;
  role?: string;
  tenantId?: string;
  tokenType?: string;
  sub?: string;
};

function normalizeApiBase(rawBase: string): string {
  const trimmed = rawBase.replace(/\/+$/, "");
  return trimmed.endsWith("/api") ? trimmed : `${trimmed}/api`;
}

function resolveBrowserApiBase(): string {
  if (typeof window !== "undefined") {
    const isLocalHost = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
    const isFileProtocol = window.location.protocol === "file:";

    if (!isLocalHost && !isFileProtocol) {
      return normalizeApiBase("/api");
    }
  }

  return normalizeApiBase(process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:4000");
}

export const API_BASE = resolveBrowserApiBase();

let cachedSessionProfile: SessionProfile | null = null;
let sessionProfilePromise: Promise<SessionProfile | null> | null = null;

function setCachedSessionProfile(profile: SessionProfile | null) {
  cachedSessionProfile = profile;
  return profile;
}

export function clearSessionCache() {
  cachedSessionProfile = null;
  sessionProfilePromise = null;
}

async function refreshSessionCookies(): Promise<boolean> {
  const response = await fetch(`${API_BASE}/auth/refresh`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });

  return response.ok;
}

async function fetchSessionProfile(): Promise<SessionProfile | null> {
  const response = await fetch(`${API_BASE}/auth/me`, {
    credentials: "include",
  });

  if (response.ok) {
    const profile = (await response.json()) as SessionProfile;
    return setCachedSessionProfile(profile);
  }

  if (response.status === 401) {
    const refreshed = await refreshSessionCookies();
    if (refreshed) {
      const refreshedResponse = await fetch(`${API_BASE}/auth/me`, {
        credentials: "include",
      });

      if (refreshedResponse.ok) {
        const profile = (await refreshedResponse.json()) as SessionProfile;
        return setCachedSessionProfile(profile);
      }
    }
  }

  clearSessionCache();
  return null;
}

export async function ensureSessionProfile(forceRefresh = false): Promise<SessionProfile | null> {
  if (!forceRefresh && cachedSessionProfile) {
    return cachedSessionProfile;
  }

  if (!forceRefresh && sessionProfilePromise) {
    return sessionProfilePromise;
  }

  sessionProfilePromise = fetchSessionProfile().finally(() => {
    sessionProfilePromise = null;
  });

  return sessionProfilePromise;
}

export function getTenantId(): string | null {
  return cachedSessionProfile?.tenantId || null;
}

export function authHeaders(defaultTenant: string) {
  return {
    "x-tenant-id": defaultTenant,
  };
}

export async function fetchWithAuth(input: string, init: RequestInit, defaultTenant: string): Promise<Response> {
  const firstRes = await fetch(input, {
    ...init,
    credentials: "include",
  });

  if (firstRes.status !== 401 && firstRes.status !== 403) {
    return firstRes;
  }

  const refreshed = await refreshSessionCookies();
  if (!refreshed) {
    clearSessionCache();
    return firstRes;
  }

  return fetch(input, {
    ...init,
    credentials: "include",
  });
}
