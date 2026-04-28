# Sales + Hiring Plugin Live Test Report

Date: 2026-04-28
Environment: Production (`https://www.zitboard.dev` -> `https://app.zitboard.dev`)
Tester: Codex

## Scope
- Review the recent Sales-plugin and onboarding-related changes in `Dashboard`.
- Create a brand-new user on `zitboard.dev`.
- Reach onboarding, choose `Sales + Hiring`, and enter the provided Google Sheets links.
- Validate:
  - Desktop Home
  - Plug-ins page
  - Sales Analytics
  - Hiring Analytics

Test links used:
- Hiring: `https://docs.google.com/spreadsheets/d/1h5s0cX8RhL6UniX3sSBfJcsQ3IYFVbddwtAqV3k6of4/edit?usp=sharing`
- Sales: `https://docs.google.com/spreadsheets/d/1kcVfOcqSn0yP4o1HM9L0pM1irOIHVsQ_lEZoJqkD_HA/edit?usp=sharing`

Primary evidence artifacts:
- `b:\VS Code\Agents\tmp-playwright-run\qa-output\sales-hiring-live-1777401594432\report.json`
- `b:\VS Code\Agents\tmp-playwright-run\qa-output\sales-hiring-live-1777401594432\*.png`

Verified test tenant:
- Email: `zitboard.live.1777401594432@example.com`
- Tenant: `signup-1qocblp`

## Recent Change Review

Recent commit sweep reviewed:
- `ad396bc` `sales and home page updated`
- `b1b7d12` `sales fix`
- `7d8288d` `sales analytics fix`
- `a460c9c` `plugin fix`
- `a7a9a98` `sales rewire deployment fix`
- `b77db69` `sales plugin rewired`
- `430a89d` `onboarding sync implementation fix`
- `592b986` `google sheets fix 2`
- `09a1c04` `sheets visibility and data annotation fixes`
- `eadec0a` `google sheets access`
- `ad3dcee` `sales google sheets fix`

High-risk implementation themes from the review:
- Auth bridge and tenant resolution changed materially in `592b986` and `b1b7d12`.
- Sales Google Sheets parsing, transactional record aggregation, and analytics endpoints were heavily rewired in `b77db69`, `a7a9a98`, `7d8288d`, and `ad396bc`.
- Hiring Google Sheets ingestion and onboarding provisioning changed in `09a1c04`, `430a89d`, and `592b986`.
- Deployment assumptions tightened in `b1b7d12`, especially around API origin, callback URL, and cookie behavior.

Notable code-level regression hotspots:
- `apps/api/src/auth/auth.controller.ts`
- `apps/api/src/auth/auth.service.ts`
- `apps/api/src/common/sales-google-sheets.ts`
- `apps/api/src/common/sales-record-parser.ts`
- `apps/api/src/common/sales-metrics.service.ts`
- `apps/api/src/common/hiring-google-sheets.ts`
- `apps/api/src/common/sheet-selector.ts`
- `apps/api/src/common/analytics.service.ts`
- `apps/web/src/components/AdvancedAnalytics.tsx`
- `apps/web/src/components/PluginSetup.tsx`

## Live Run Summary
1. Opened `https://www.zitboard.dev/signup`.
2. Created a brand-new account successfully.
3. Landed on onboarding welcome and entered setup.
4. Selected `Sales + Hiring`.
5. Completed workspace, CRM, sales, and hiring setup.
6. Entered both provided Google Sheets links.
7. Finished onboarding and reached `https://app.zitboard.dev/`.
8. Opened Plug-ins, Sales Analytics, and Hiring Analytics.
9. Re-checked backend endpoints with the real issued bearer token and tenant header from the same fresh account.

## Findings

### 1. Critical: Both plugin refresh endpoints still fail with raw HTTP 500
Repro:
- Open `Plug-ins`.
- Click `Refresh Sales Aggregates`.
- Click `Refresh Hiring Aggregates`.

Observed:
- `POST /api/plugins/analytics/refresh/sales` -> `500`
- `POST /api/plugins/analytics/refresh/hiring` -> `500`
- Response body for both: `{"statusCode":500,"message":"Internal server error"}`

Impact:
- Neither plugin ingestion path can be refreshed successfully from a fresh workspace.
- Stats remain zero for both plugins.

Notes:
- This is especially concerning because the current controller code appears intended to return structured diagnostic payloads instead of raw `500`s. Production behavior suggests deployed code drift or exceptions escaping before the controller-level fallback is reached.

### 2. Critical: Dashboard Home composition APIs fail with HTTP 500 when called with the real issued session
Verified using the fresh account’s issued access token and tenant header:
- `GET /api/analytics/recommendations` -> `500`
- `GET /api/analytics/sales-trend` -> `500`
- `GET /api/analytics/sales-forecast` -> `500`
- `GET /api/analytics/hiring-funnel` -> `500`

Impact:
- Home dashboard analytics cannot render correctly for a newly onboarded workspace.
- This aligns with the mostly empty/partial home state observed immediately after onboarding.

### 3. Critical: Hiring Analytics still fails with raw HTTP 500
Observed in UI:
- Hiring Analytics page rendered an error state: `Failed to load hiring analytics.`

Verified with the real issued bearer token and tenant header:
- `GET /api/hiring/analytics?...` -> `500`
- Response body: `{"statusCode":500,"message":"Internal server error"}`

Impact:
- Hiring Analytics is unusable for the fresh test tenant.

Notes:
- The current `hiring.controller.ts` code appears designed to return a typed partial diagnostic payload, but production still returns a raw `500`.

### 4. High: Sales Analytics page loads, but no sales data is imported
Observed in UI:
- Sales Analytics page loaded but showed:
  - `No sales records found for the selected period. Try selecting a wider date range or checking your sync configuration.`

Verified with the real issued bearer token and tenant header:
- `GET /api/sales/monthly?...` -> `200` with `[]`

Plug-ins page also showed:
- Sales source saved as `google-sheets`
- Sales sheet link persisted
- Sales ingestion stats all stayed at `0`

Impact:
- Sales Analytics is technically reachable but functionally empty after successful onboarding.

### 5. High: Hiring plugin configuration persists, but ingestion never starts
Observed on Plug-ins page:
- Hiring source saved as `google-sheets`
- Hiring link persisted
- Hiring ingestion stats stayed at:
  - `Total Jobs: 0`
  - `Completed: 0`
  - `Records Processed: 0`

Impact:
- The tenant appears configured, but no usable hiring data is ingested.
- This is consistent with the failed hiring refresh and failed hiring analytics endpoint.

### 6. Medium: Onboarding completion is still slow
Observed:
- `POST /api/onboarding/complete` flow took about `36.6s`.

Impact:
- The flow does eventually finish, but the user waits a long time with very little confidence about whether setup succeeded.

### 7. Medium: Public signup is timing-sensitive before Supabase runtime config hydrates
Observed during the first fresh run:
- Immediate submit on the public signup page triggered:
  - `Email/password auth is temporarily unavailable. Please use Google, Microsoft, or Twitter login.`

Follow-up verification:
- `GET https://www.zitboard.dev/api/auth/public-config` returned `200`
- Waiting for that response before submitting allowed signup to work.

Impact:
- Fast user interaction on the public signup page can fail before the runtime auth config is ready.

## What Worked
- Public signup can succeed once the auth runtime config finishes hydrating.
- Fresh signup reached onboarding.
- The onboarding wizard accepted both Google Sheets links.
- Onboarding completed and the tenant was marked `completed`.
- Plug-ins page persisted both configured `google-sheets` sources.
- Sales Analytics route opened without crashing the whole page.

## Key Mismatch Between Code Review and Production Behavior
- Current controller code in:
  - `apps/api/src/plugins/plugins.controller.ts`
  - `apps/api/src/hiring/hiring.controller.ts`
  suggests typed fallback responses were intended for refresh and analytics failures.
- Production is still returning raw `500 Internal Server Error` responses for those paths.

This strongly suggests one of:
- deployed code is behind the current repo,
- exceptions are thrown before the controller fallback path,
- or a lower-level guard/service path is failing before structured handling is applied.

## Likely Regression Surfaces
- Google Sheets sync execution paths in:
  - `apps/api/src/common/sales-google-sheets.ts`
  - `apps/api/src/common/hiring-google-sheets.ts`
- Post-onboarding provisioning in:
  - `apps/api/src/onboarding/onboarding-provisioning.service.ts`
- Dashboard analytics composition in:
  - `apps/api/src/common/analytics.service.ts`
- Sales record parsing and aggregation in:
  - `apps/api/src/common/sales-record-parser.ts`
  - `apps/api/src/common/sales-metrics.service.ts`
- Sheet tab selection logic in:
  - `apps/api/src/common/sheet-selector.ts`

## Recommended Next Steps
1. Pull production logs for:
   - `/api/plugins/analytics/refresh/sales`
   - `/api/plugins/analytics/refresh/hiring`
   - `/api/hiring/analytics`
   - `/api/analytics/recommendations`
   - `/api/analytics/sales-trend`
   - `/api/analytics/sales-forecast`
   - `/api/analytics/hiring-funnel`
2. Confirm the deployed build actually includes the controller fallback changes currently present in the repo.
3. Verify production DB schema and migrations for the recent hiring and sales changes, including the newer hiring date fields.
4. Add a production-like smoke test that covers:
   - fresh signup
   - onboarding with both Google Sheets links
   - plugin refresh for both plugins
   - Home dashboard APIs
   - Sales Analytics
   - Hiring Analytics
5. Harden public auth bootstrap so the signup form cannot submit before `public-config` hydration completes.
