#!/usr/bin/env node

const ACCESS_COOKIE_NAMES = [
  "dashboard_access_token",
  "access_token",
  "dashboardToken",
];

const REFRESH_COOKIE_NAMES = [
  "dashboard_refresh_token",
  "refresh_token",
  "dashboardRefreshToken",
];

function normalizeApiBase(rawBase) {
  const trimmed = String(rawBase || "").replace(/\/+$/, "");
  if (!trimmed) {
    throw new Error("AUTH_SMOKE_API_BASE is required");
  }
  return trimmed.endsWith("/api") ? trimmed : `${trimmed}/api`;
}

function readRequiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function readSetCookies(response) {
  if (typeof response.headers.getSetCookie === "function") {
    return response.headers.getSetCookie();
  }

  const combined = response.headers.get("set-cookie");
  if (!combined) {
    return [];
  }

  return combined.split(/,(?=[^;]+=[^;]+)/g).map((value) => value.trim());
}

function buildCookieHeader(setCookies) {
  return setCookies.map((cookie) => cookie.split(";", 1)[0]).join("; ");
}

function hasCookie(setCookies, candidates) {
  return setCookies.some((cookie) => candidates.some((name) => cookie.startsWith(`${name}=`)));
}

async function readJsonSafe(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function main() {
  const apiBase = normalizeApiBase(process.env.AUTH_SMOKE_API_BASE || "https://app.zitboard.dev/api");
  const accessToken = readRequiredEnv("AUTH_SMOKE_ACCESS_TOKEN");
  const tenantId = readRequiredEnv("AUTH_SMOKE_TENANT_ID");
  const role = process.env.AUTH_SMOKE_ROLE || "admin";
  const supabaseUrl = process.env.AUTH_SMOKE_SUPABASE_URL;
  const supabaseAnonKey = process.env.AUTH_SMOKE_SUPABASE_ANON_KEY;

  const bridgePayload = {
    accessToken,
    tenantId,
    role,
    ...(supabaseUrl ? { supabaseUrl } : {}),
    ...(supabaseAnonKey ? { supabaseAnonKey } : {}),
  };

  console.log(`[auth-smoke] Bridging signup session against ${apiBase}`);

  const bridgeResponse = await fetch(`${apiBase}/auth/supabase-login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify(bridgePayload),
  });

  const bridgeBody = await readJsonSafe(bridgeResponse);
  const setCookies = readSetCookies(bridgeResponse);

  if (!bridgeResponse.ok) {
    throw new Error(`Supabase bridge failed with ${bridgeResponse.status}: ${JSON.stringify(bridgeBody)}`);
  }

  if (!hasCookie(setCookies, ACCESS_COOKIE_NAMES) || !hasCookie(setCookies, REFRESH_COOKIE_NAMES)) {
    throw new Error("Bridge login succeeded but did not issue both access and refresh cookies");
  }

  const cookieHeader = buildCookieHeader(setCookies);

  const meResponse = await fetch(`${apiBase}/auth/me`, {
    headers: {
      cookie: cookieHeader,
    },
  });
  const meBody = await readJsonSafe(meResponse);

  if (!meResponse.ok) {
    throw new Error(`Cookie auth failed on /auth/me with ${meResponse.status}: ${JSON.stringify(meBody)}`);
  }

  const onboardingResponse = await fetch(`${apiBase}/onboarding/status`, {
    headers: {
      cookie: cookieHeader,
      "x-tenant-id": tenantId,
    },
  });
  const onboardingBody = await readJsonSafe(onboardingResponse);

  if (!onboardingResponse.ok) {
    throw new Error(
      `Onboarding status failed with ${onboardingResponse.status}: ${JSON.stringify(onboardingBody)}`,
    );
  }

  const onboardingStatus = onboardingBody?.status;
  const shouldRedirectToOnboarding = onboardingStatus === "not_started" || onboardingStatus === "in_progress";

  console.log(JSON.stringify({
    bridgeStatus: bridgeResponse.status,
    cookieAuthStatus: meResponse.status,
    onboardingStatus,
    tenantId: meBody?.tenantId,
    email: meBody?.email,
    shouldRedirectToOnboarding,
  }, null, 2));

  if (!shouldRedirectToOnboarding) {
    console.warn(
      `[auth-smoke] Onboarding status is ${String(onboardingStatus)}. A brand-new tenant should usually be not_started or in_progress.`,
    );
  } else {
    console.log("[auth-smoke] Expected route outcome: callback -> / -> OnboardingGate -> /onboarding");
  }
}

main().catch((error) => {
  console.error(`[auth-smoke] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
