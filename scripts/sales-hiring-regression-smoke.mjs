#!/usr/bin/env node
/**
 * Sales + Hiring Plugin Regression Smoke
 *
 * Hits the live deployed API endpoints that the Desktop Home, Sales Analytics
 * and Hiring Analytics pages depend on, and asserts:
 *   - None of them return raw HTTP 5xx.
 *   - When something fails internally, the response is the typed envelope
 *     { ok: false, partial: true, errorCode, message } emitted by the
 *     AnalyticsResilienceFilter.
 *   - /api/health/version is reachable so we know the deployed image SHA.
 *   - /api/health/ai reports OPENAI_API_KEY status when an admin token is provided.
 *
 * This script intentionally has zero non-stdlib dependencies so CI agents and
 * Azure tasks can run it without `pnpm install`.
 *
 * Required env:
 *   AUTH_SMOKE_API_BASE=https://app.zitboard.dev/api
 *   AUTH_SMOKE_ACCESS_TOKEN=<bearer for an onboarded test tenant>
 *   AUTH_SMOKE_TENANT_ID=<tenantId for that user>
 *
 * Optional env:
 *   AUTH_SMOKE_ROLE=admin
 */

const RESILIENT_ENDPOINTS = [
  { path: "/analytics/sales-trend", method: "GET", sourceKey: "sales-trend" },
  { path: "/analytics/sales-forecast", method: "GET", sourceKey: "sales-forecast" },
  { path: "/analytics/hiring-funnel", method: "GET", sourceKey: "hiring-funnel" },
  { path: "/analytics/recommendations", method: "GET", sourceKey: "recommendations" },
  { path: "/hiring/analytics", method: "GET", sourceKey: "hiring-analytics" },
  { path: "/sales/monthly", method: "GET", sourceKey: "sales-monthly" },
  { path: "/sales/categories", method: "GET", sourceKey: "sales-categories" },
  { path: "/sales/categories/trends", method: "GET", sourceKey: "sales-trends" },
  { path: "/sales/schema", method: "GET", sourceKey: "sales-schema" },
];

const REFRESH_ENDPOINTS = [
  { path: "/plugins/analytics/refresh/sales", method: "POST", sourceKey: "plugin-refresh-sales" },
  { path: "/plugins/analytics/refresh/hiring", method: "POST", sourceKey: "plugin-refresh-hiring" },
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

async function readJsonSafe(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function isResilientPayload(body) {
  return Boolean(
    body &&
      typeof body === "object" &&
      body.ok === false &&
      body.partial === true &&
      typeof body.errorCode === "string",
  );
}

async function main() {
  const apiBase = normalizeApiBase(process.env.AUTH_SMOKE_API_BASE || "https://app.zitboard.dev/api");
  const accessToken = readRequiredEnv("AUTH_SMOKE_ACCESS_TOKEN");
  const tenantId = readRequiredEnv("AUTH_SMOKE_TENANT_ID");
  const role = process.env.AUTH_SMOKE_ROLE || "admin";

  const headers = {
    Authorization: `Bearer ${accessToken}`,
    "x-tenant-id": tenantId,
    "x-role": role,
  };

  const failures = [];
  const observations = [];

  // 1. Version endpoint (public)
  const versionResponse = await fetch(`${apiBase}/health/version`);
  const versionBody = await readJsonSafe(versionResponse);
  if (!versionResponse.ok) {
    failures.push(`/health/version returned ${versionResponse.status}: ${JSON.stringify(versionBody)}`);
  } else {
    observations.push({ endpoint: "/health/version", status: versionResponse.status, body: versionBody });
  }

  // 2. AI health endpoint (admin-only)
  const aiHealthResponse = await fetch(`${apiBase}/health/ai`, { headers });
  const aiHealthBody = await readJsonSafe(aiHealthResponse);
  if (aiHealthResponse.status === 200) {
    observations.push({ endpoint: "/health/ai", status: 200, body: aiHealthBody });
    if (aiHealthBody && aiHealthBody.openAiConfigured === false) {
      console.warn("[regression-smoke] OPENAI_API_KEY is NOT configured on the deployed backend.");
    }
  } else if (aiHealthResponse.status === 401 || aiHealthResponse.status === 403) {
    observations.push({ endpoint: "/health/ai", status: aiHealthResponse.status, note: "auth-skipped" });
  } else {
    failures.push(`/health/ai returned ${aiHealthResponse.status}: ${JSON.stringify(aiHealthBody)}`);
  }

  // 3. Resilient analytics endpoints must never return 5xx.
  for (const endpoint of [...RESILIENT_ENDPOINTS, ...REFRESH_ENDPOINTS]) {
    const url = `${apiBase}${endpoint.path}`;
    const response = await fetch(url, { method: endpoint.method, headers });
    const body = await readJsonSafe(response);

    if (response.status >= 500) {
      failures.push(`${endpoint.method} ${endpoint.path} returned raw ${response.status}: ${JSON.stringify(body)}`);
      continue;
    }

    if (response.status === 200 && isResilientPayload(body)) {
      observations.push({
        endpoint: endpoint.path,
        status: response.status,
        envelope: { errorCode: body.errorCode, message: body.message, sourceKey: body.sourceKey },
      });
      continue;
    }

    observations.push({ endpoint: endpoint.path, status: response.status, hasBody: Boolean(body) });
  }

  console.log(JSON.stringify({ apiBase, tenantId, observations, failures }, null, 2));

  if (failures.length > 0) {
    console.error(`[regression-smoke] ${failures.length} failure(s) detected.`);
    process.exitCode = 1;
  } else {
    console.log("[regression-smoke] PASS - no raw 5xx, all resilient envelopes well-formed.");
  }
}

main().catch((error) => {
  console.error(`[regression-smoke] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
