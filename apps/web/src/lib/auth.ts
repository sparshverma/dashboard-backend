export type SessionProfile = {
  exp?: number;
  email?: string;
  fullName?: string;
  role?: string;
  tenantId?: string;
  tokenType?: string;
  sub?: string;
  profilePhoto?: string;
};

export type IssuedSession = {
  accessToken?: string;
  refreshToken?: string;
  tokenType?: string;
  email?: string;
  fullName?: string;
  tenantId?: string;
  role?: string;
};

const SESSION_STORAGE_KEY = "dashboard_issued_session";
const PROFILE_CACHE_KEY = "dashboard_session_profile";
const PROFILE_CACHE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_LOCAL_API_ORIGIN = "http://127.0.0.1:4000";

function normalizeApiBase(rawBase: string): string {
  const trimmed = rawBase.replace(/\/+$/, "");
  return trimmed.endsWith("/api") ? trimmed : `${trimmed}/api`;
}

type ResolveApiBaseOptions = {
  configuredApiUrl?: string | null;
  nodeEnv?: string;
  windowLocation?: Pick<Location, "hostname" | "protocol"> | null;
};

export function resolveApiBase(options: ResolveApiBaseOptions = {}): string {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV;
  const windowLocation =
    options.windowLocation === undefined ? (typeof window !== "undefined" ? window.location : null) : options.windowLocation;

  // In the browser, always prioritize relative "/api" in production (or when not on localhost)
  // to leverage same-domain Next.js proxying and prevent third-party cookie blocking.
  if (windowLocation) {
    const isLocalHost = windowLocation.hostname === "localhost" || windowLocation.hostname === "127.0.0.1";
    const isFileProtocol = windowLocation.protocol === "file:";

    if (!isLocalHost && !isFileProtocol) {
      return normalizeApiBase("/api");
    }
  }

  // Fallback to configured URL for server-side fetches or localhost environments
  const configuredApiUrl = options.configuredApiUrl?.trim() || process.env.NEXT_PUBLIC_API_URL?.trim();
  if (configuredApiUrl) {
    return normalizeApiBase(configuredApiUrl);
  }

  if (nodeEnv === "production") {
    return normalizeApiBase("/api");
  }

  return normalizeApiBase(DEFAULT_LOCAL_API_ORIGIN);
}

export const API_BASE = resolveApiBase();

let cachedSessionProfile: SessionProfile | null = null;
let sessionProfilePromise: Promise<SessionProfile | null> | null = null;

function canUseSessionStorage() {
  return typeof window !== "undefined" && typeof window.sessionStorage !== "undefined";
}

function readIssuedSession(): IssuedSession | null {
  if (!canUseSessionStorage()) {
    return null;
  }

  try {
    const rawValue = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!rawValue) {
      return null;
    }

    return JSON.parse(rawValue) as IssuedSession;
  } catch {
    return null;
  }
}

export function buildAuthHeaders(headers?: HeadersInit) {
  const nextHeaders = new Headers(headers);
  const issuedSession = readIssuedSession();

  if (issuedSession?.accessToken && !nextHeaders.has("Authorization")) {
    nextHeaders.set("Authorization", `Bearer ${issuedSession.accessToken}`);
  }

  return nextHeaders;
}

function resolveTenantId(defaultTenant?: string) {
  const preferredTenant = defaultTenant?.trim();
  if (preferredTenant) {
    return preferredTenant;
  }

  const cachedTenant = cachedSessionProfile?.tenantId?.trim();
  if (cachedTenant) {
    return cachedTenant;
  }

  const issuedSessionTenant = readIssuedSession()?.tenantId?.trim();
  if (issuedSessionTenant) {
    return issuedSessionTenant;
  }

  return "";
}

function buildTenantAwareHeaders(defaultTenant: string | undefined, headers?: HeadersInit) {
  const nextHeaders = buildAuthHeaders(headers);
  const tenantId = resolveTenantId(defaultTenant);
  if (tenantId && !nextHeaders.has("x-tenant-id")) {
    nextHeaders.set("x-tenant-id", tenantId);
  }
  return nextHeaders;
}

function setCachedSessionProfile(profile: SessionProfile | null) {
  cachedSessionProfile = profile;
  if (profile && canUseSessionStorage()) {
    try {
      window.sessionStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify({ profile, ts: Date.now() }));
    } catch { /* ignore */ }
  }
  return profile;
}

function readPersistedProfile(): SessionProfile | null {
  if (!canUseSessionStorage()) return null;
  try {
    const raw = window.sessionStorage.getItem(PROFILE_CACHE_KEY);
    if (!raw) return null;
    const { profile, ts } = JSON.parse(raw) as { profile: SessionProfile; ts: number };
    if (Date.now() - ts > PROFILE_CACHE_TTL_MS) {
      window.sessionStorage.removeItem(PROFILE_CACHE_KEY);
      return null;
    }
    return profile;
  } catch {
    return null;
  }
}

export function rememberIssuedSession(session: IssuedSession | null | undefined) {
  if (!canUseSessionStorage()) {
    return;
  }

  if (!session?.accessToken && !session?.refreshToken) {
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    return;
  }

  window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
}

function softClearSessionCache() {
  cachedSessionProfile = null;
  sessionProfilePromise = null;
}

export function clearSessionCache() {
  softClearSessionCache();
  if (canUseSessionStorage()) {
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    window.sessionStorage.removeItem(PROFILE_CACHE_KEY);
  }
}

export function hasIssuedSession(): boolean {
  return !!readIssuedSession()?.accessToken;
}

async function refreshSessionCookies(): Promise<boolean> {
  const issuedSession = readIssuedSession();
  const response = await fetch(`${API_BASE}/auth/refresh`, {
    method: "POST",
    credentials: "include",
    headers: buildAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(issuedSession?.refreshToken ? { refreshToken: issuedSession.refreshToken } : {}),
  });

  if (response.ok) {
    const refreshedSession = (await response.json().catch(() => null)) as IssuedSession | null;
    if (refreshedSession?.accessToken || refreshedSession?.refreshToken) {
      rememberIssuedSession({
        ...issuedSession,
        ...refreshedSession,
      });
    }
  }

  return response.ok;
}

async function fetchSessionProfile(): Promise<SessionProfile | null> {
  const response = await fetch(`${API_BASE}/auth/me`, {
    credentials: "include",
    headers: buildAuthHeaders(),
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
        headers: buildAuthHeaders(),
      });

      if (refreshedResponse.ok) {
        const profile = (await refreshedResponse.json()) as SessionProfile;
        return setCachedSessionProfile(profile);
      }
    }

    clearSessionCache();
    return null;
  }

  softClearSessionCache();
  return null;
}

export async function ensureSessionProfile(forceRefresh = false): Promise<SessionProfile | null> {
  if (!forceRefresh && cachedSessionProfile) {
    return cachedSessionProfile;
  }

  if (!forceRefresh) {
    const persisted = readPersistedProfile();
    if (persisted) {
      cachedSessionProfile = persisted;
      return persisted;
    }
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
  const headers: Record<string, string> = {
    "x-tenant-id": defaultTenant,
  };
  const issuedSession = readIssuedSession();
  if (issuedSession?.accessToken) {
    headers.Authorization = `Bearer ${issuedSession.accessToken}`;
  }
  return headers;
}

export async function fetchWithAuth(input: string, init: RequestInit, defaultTenant?: string): Promise<Response> {
  const firstRes = await fetch(input, {
    ...init,
    credentials: "include",
    headers: buildTenantAwareHeaders(defaultTenant, init.headers),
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
    headers: buildTenantAwareHeaders(defaultTenant, init.headers),
  });
}
