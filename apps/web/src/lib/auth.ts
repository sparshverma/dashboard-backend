export const ACCESS_TOKEN_KEY = "dashboard_access_token";
export const REFRESH_TOKEN_KEY = "dashboard_refresh_token";
export const TENANT_ID_KEY = "tenantId";

type JwtPayload = {
  exp?: number;
  tenantId?: string;
};

function normalizeApiBase(rawBase: string): string {
  const trimmed = rawBase.replace(/\/+$/, "");
  return trimmed.endsWith("/api") ? trimmed : `${trimmed}/api`;
}

export const API_BASE = normalizeApiBase(process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:4000");

export function getAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function getRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(REFRESH_TOKEN_KEY);
}

export function saveTokens(accessToken: string, refreshToken: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
  localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);

  const payload = parseJwt(accessToken);
  if (payload?.tenantId) {
    localStorage.setItem(TENANT_ID_KEY, payload.tenantId);
  }
}

export function clearTokens() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(TENANT_ID_KEY);
}

export function authHeaders(defaultTenant: string) {
  const token = getAccessToken();
  return {
    Authorization: token ? `Bearer ${token}` : "",
    "x-tenant-id": defaultTenant,
  };
}

function parseJwt(token: string): JwtPayload | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) {
      return null;
    }
    return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as JwtPayload;
  } catch {
    return null;
  }
}

export function getTenantId(): string | null {
  if (typeof window === "undefined") return null;

  const storedTenantId = localStorage.getItem(TENANT_ID_KEY);
  if (storedTenantId) {
    return storedTenantId;
  }

  const token = getAccessToken();
  if (!token) {
    return null;
  }

  const payload = parseJwt(token);
  const tenantId = payload?.tenantId || null;
  if (tenantId) {
    localStorage.setItem(TENANT_ID_KEY, tenantId);
  }
  return tenantId;
}

function isExpiringSoon(token: string, skewSeconds = 30): boolean {
  const payload = parseJwt(token);
  if (!payload?.exp) {
    return true;
  }
  const now = Math.floor(Date.now() / 1000);
  return payload.exp - now <= skewSeconds;
}

export async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) {
    clearTokens();
    return null;
  }

  const res = await fetch(`${API_BASE}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  });

  if (!res.ok) {
    clearTokens();
    return null;
  }

  const data = (await res.json()) as { accessToken: string; refreshToken: string };
  saveTokens(data.accessToken, data.refreshToken);
  return data.accessToken;
}

export async function ensureAccessToken(): Promise<string | null> {
  const token = getAccessToken();
  if (!token) {
    return refreshAccessToken();
  }

  if (isExpiringSoon(token)) {
    return refreshAccessToken();
  }

  return token;
}

export async function fetchWithAuth(input: string, init: RequestInit, defaultTenant: string): Promise<Response> {
  const firstToken = await ensureAccessToken();
  const firstRes = await fetch(input, {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: firstToken ? `Bearer ${firstToken}` : "",
      "x-tenant-id": defaultTenant,
    },
  });

  if (firstRes.status !== 401) {
    return firstRes;
  }

  const secondToken = await refreshAccessToken();
  if (!secondToken) {
    return firstRes;
  }

  return fetch(input, {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: `Bearer ${secondToken}`,
      "x-tenant-id": defaultTenant,
    },
  });
}
