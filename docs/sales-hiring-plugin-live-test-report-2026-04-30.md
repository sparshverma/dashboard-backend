# Sales + Hiring Plugin Live Test — Implementation Report (2026-04-30)

Implements the fixes and regression suite described in
`C:\Users\spars\.windsurf\plans\sales-hiring-live-fix-and-regression-70ea6d.md`.

## Fixes landed

| ID | Area | Description |
|----|------|-------------|
| A | Frontend | `AdvancedAnalytics.tsx` no longer treats `partial: true` as fatal. A new `analytics-warning-card` banner renders inline so Hiring Analytics never shows the red "Failed to load hiring analytics" card while data is still partially available. |
| B | Frontend | Audited `DashboardShell.tsx` — the existing all-four-failed gate is correct. Root cause for the Home red card was upstream (raw 5xx escaping the controller try/catch); fixed by Fix C. |
| C | Backend | New `AnalyticsResilienceFilter` (registered globally in `main.ts`) converts uncaught exceptions on resilient analytics paths into typed `{ ok:false, partial:true, errorCode, sourceKey, requestId }` envelopes. Auth and validation errors pass through unchanged. |
| D | Backend | Sales sync now emits a typed `SHEET_UNRECOGNIZED_SCHEMA` issue when the parser yields zero records, and logs the detected date / total / category columns so operators can extend `sales-record-parser.ts` aliases. |
| F | Backend | `OPENAI_ANALYSIS_MODEL` default fixed from the invalid `gpt-5.4-mini` to `gpt-4o-mini` (matched in `.env.example`). Added structured request/success/failure logs so OpenAI usage is verifiable from Azure logs. Added `isOpenAiConfigured` and `openAiModelName` getters on `AiService`. |
| G | Backend | New `HealthModule` with `GET /api/health/version` (public; reports commit / branch / build timestamp / env / uptime) and `GET /api/health/ai` (admin-only; reports OpenAI configuration). |

## Regression suite

- **Unit:** `apps/api/src/common/analytics-resilience.filter.spec.ts` — 8 tests, all green. Covers resilient envelope creation, source-key mapping, 401/403/4xx pass-through, non-resilient path pass-through, and `x-request-id` propagation.
- **Smoke:** `scripts/sales-hiring-regression-smoke.mjs` (no-deps, runnable via `pnpm run smoke:sales-hiring`). Hits every resilient endpoint plus the two health endpoints against the live deployment, asserts no raw 5xx, and prints a JSON observation report.
- **E2E:** `tests/e2e/sales-hiring-plugin.spec.ts` (Playwright). Asserts Desktop Home, Sales Analytics, and Hiring Analytics never show the hard error card; spot-checks resilient endpoints and `/api/health/version`. Run via `pnpm test:e2e`.
- **CI:** `.github/workflows/sales-hiring-regression.yml` runs API unit tests on PRs that touch the relevant paths, and runs the live smoke + Playwright suite nightly + on-demand using repository secrets (`AUTH_SMOKE_*`, `E2E_*`).

## Deployment runbook

1. Merge this branch to `main` and let Azure rebuild the API container.
2. Verify the running commit:
   ```bash
   curl https://api.<your-azure-app>.azurecontainerapps.io/api/health/version
   ```
   Expect the response `commit` field to match the freshly merged SHA. If it doesn't, the Azure deployment trigger is misconfigured (the original Apr 28 hypothesis).
3. In Azure Portal → App Service → Configuration, set `OPENAI_ANALYSIS_MODEL=gpt-4o-mini` (or whichever model the deployed key has access to). Confirm `OPENAI_API_KEY` is present.
4. As an admin user, hit:
   ```bash
   curl -H "Authorization: Bearer $TOKEN" -H "x-tenant-id: $TENANT" \
        https://<api>/api/health/ai
   ```
   Expect `openAiConfigured: true`, `model: "gpt-4o-mini"`.
5. Hit `/api/analytics/recommendations` and confirm `analysis.source === "openai"` (not `"heuristic"`).
6. Run the regression smoke:
   ```bash
   AUTH_SMOKE_API_BASE=https://<api>/api \
   AUTH_SMOKE_ACCESS_TOKEN=$TOKEN \
   AUTH_SMOKE_TENANT_ID=$TENANT \
   pnpm run smoke:sales-hiring
   ```
   Expect exit code 0 and zero entries in `failures`.

## Sales sheet zero-rows path

If after redeploying the Sales Analytics page is still empty, tail the API logs and look for:

```
[SalesGoogleSheets] Sales sheet for tenant <id> parsed 0 records | dateColumn=<...> totalColumn=<...> categories=[<...>] currency=<...>
```

The detected columns will tell you exactly which header aliases to add to `apps/api/src/common/sales-record-parser.ts` (e.g. add `sales_amount`, `closed_at`, `deal_value` to `TOTAL_ALIASES` / `DATE_ALIASES` if your sheet uses those).

## Files changed

- `apps/api/src/main.ts`
- `apps/api/src/app.module.ts`
- `apps/api/src/common/analytics-resilience.filter.ts` *(new)*
- `apps/api/src/common/analytics-resilience.filter.spec.ts` *(new)*
- `apps/api/src/common/sales-google-sheets.ts`
- `apps/api/src/ai/ai.service.ts`
- `apps/api/src/health/health.controller.ts` *(new)*
- `apps/api/src/health/health.module.ts` *(new)*
- `apps/web/src/components/AdvancedAnalytics.tsx`
- `apps/web/src/app/dashboard.css`
- `.env.example`
- `package.json`
- `scripts/sales-hiring-regression-smoke.mjs` *(new)*
- `tests/e2e/sales-hiring-plugin.spec.ts` *(new)*
- `tests/e2e/playwright.config.ts` *(new)*
- `tests/e2e/tsconfig.json` *(new)*
- `.github/workflows/sales-hiring-regression.yml` *(new)*
- `Dashboard/docs/sales-hiring-plugin-live-test-report-2026-04-30.md` *(this file)*

## Verification commands run locally

```text
apps/api: tsc --noEmit          → 0 errors
apps/web: tsc --noEmit          → 0 errors
apps/api: jest (5 targeted)     → 25 tests passed (analytics-resilience, analytics service,
                                  sales-record-parser, hiring-google-sheets, ai.service)
```
