# Sales + Hiring Plugin Live Test Report

Date: 2026-04-27
Tester: GitHub Copilot (evidence-driven QA flow)
Environment: Production (`https://www.zitboard.dev` -> `https://app.zitboard.dev`)

## Scope
- Review recent Sales plugin and onboarding-related changes in Dashboard repo.
- Run full sign-up + onboarding flow as a new user.
- Select `Sales + Hiring` scope.
- Configure both plugins using provided Google Sheets links:
  - Hiring: `https://docs.google.com/spreadsheets/d/1h5s0cX8RhL6UniX3sSBfJcsQ3IYFVbddwtAqV3k6of4/edit?usp=sharing`
  - Sales: `https://docs.google.com/spreadsheets/d/1kcVfOcqSn0yP4o1HM9L0pM1irOIHVsQ_lEZoJqkD_HA/edit?usp=sharing`
- Validate Sales Analytics and Hiring Analytics behavior after onboarding.

## Recent Change Review (Code + Commit Sweep)
Reviewed commit set around latest Sales/Hiring rewires:
- `ad396bc` sales and home page updated
- `b1b7d12` sales fix
- `7d8288d` sales analytics fix
- `a460c9c` plugin fix
- `a7a9a98` sales rewire deployment fix
- `b77db69` sales plugin rewired
- `430a89d` onboarding sync implementation fix
- `592b986` google sheets fix 2
- `09a1c04` sheets visibility and data annotation fixes
- `eadec0a` google sheets access
- `ad3dcee` sales google sheets fix

Primary files touched across these commits:
- `apps/api/src/common/sales-google-sheets.ts`
- `apps/api/src/common/sales-sync.service.ts`
- `apps/api/src/common/sales-metrics.service.ts`
- `apps/api/src/common/analytics.service.ts`
- `apps/api/src/common/hiring-google-sheets.ts`
- `apps/api/src/hiring/hiring.service.ts`
- `apps/api/src/onboarding/onboarding-provisioning.service.ts`
- `apps/web/src/components/AdvancedAnalytics.tsx`
- `apps/web/src/components/DashboardShell.tsx`

Notable implementation direction observed:
- Sales ingestion now supports both legacy lead sync and transactional record sync.
- Onboarding provisioning now attempts sales and hiring refresh during setup completion.
- Hiring pipeline logic now leans on Google Sheets path with stronger parsing heuristics.
- Dashboard analytics now relies on `/api/analytics/*` endpoints and AI recommendations composition.

## Live Test Execution Summary
1. Opened login/signup on production.
2. Created a brand-new account successfully.
3. Landed on onboarding and selected `Sales + Hiring`.
4. Completed all onboarding steps.
5. Entered provided Sales and Hiring Google Sheets links exactly.
6. Finished onboarding and reached dashboard.
7. Checked:
   - Desktop Home
   - Sales Analytics
   - Hiring Analytics
   - Plugins page (config + refresh)

## Findings (Prioritized)

### 1) Critical: Plugin refresh endpoints return HTTP 500
- Repro:
  - Open `Plug-ins` page.
  - Click `Refresh Sales Aggregates`.
  - Click `Refresh Hiring Aggregates`.
- Result:
  - Both calls fail with 500.
- Captured API evidence:
  - `POST /api/plugins/analytics/refresh/sales` -> `500` body `{"statusCode":500,"message":"Internal server error"}`
  - `POST /api/plugins/analytics/refresh/hiring` -> `500` body `{"statusCode":500,"message":"Internal server error"}`
- User impact:
  - Ingestion never progresses; job stats remain zero.

### 2) Critical: Hiring analytics endpoint fails with HTTP 500
- Repro:
  - Open `Analytics` -> `Hiring analytics`.
- Result:
  - UI shows `Failed to load hiring analytics.`
- Captured API evidence:
  - `GET /api/hiring/analytics?...` -> `500` body `{"statusCode":500,"message":"Internal server error"}`
- User impact:
  - Hiring analytics page unusable.

### 3) Critical: Dashboard home analytics endpoints fail with HTTP 500
- Repro:
  - Open `Desktop Home` and hit `Retry` in dashboard error card.
- Result:
  - Dashboard remains in error state.
- Captured API evidence:
  - `GET /api/analytics/recommendations` -> 500
  - `GET /api/analytics/hiring-funnel` -> 500
  - `GET /api/analytics/sales-trend` -> 500
  - `GET /api/analytics/sales-forecast` -> 500
  - Each returned body: `{"statusCode":500,"message":"Internal server error"}`
- User impact:
  - Home dashboard cannot render for newly onboarded workspace.

### 4) High: Sales analytics loads but has no ingested data after successful onboarding config
- Repro:
  - Open `Analytics` -> `Sales analytics` after onboarding + plugin links configured.
- Result:
  - UI shows `No sales records found for the selected period...`
- Captured API evidence (all 200 but empty):
  - `GET /api/sales/monthly?...` -> `[]`
  - `GET /api/sales/categories?...` -> `[]`
  - `GET /api/sales/categories/trends?...` -> `[]`
  - `GET /api/sales/schema` -> `{"categories":[],"currencyCode":null}`
- User impact:
  - Sales analytics appears operational but with zero imported records.

### 5) Medium: Onboarding completion appears long-running before dashboard transition
- Observed:
  - `POST /api/onboarding/complete` took ~36.5s during test.
- User impact:
  - Perceived setup delay and uncertainty around completion state.

### 6) Medium: Public auth page logs runtime-config errors
- Observed on login page:
  - Console reported missing Supabase runtime config and aborted public-config fetch during early page interactions.
- User impact:
  - Potentially brittle auth bootstrap path; may explain intermittent login/signup instability.

## Additional Observations
- Plugins page correctly persisted both provided Google Sheets links and shows configured source `google-sheets` for both plugins.
- Despite configuration persistence, ingestion stats stayed at zero (`Total Jobs`, `Completed`, `Records Processed` all `0`).
- The failures are backend-originating (API returns 500), not only frontend rendering bugs.

## Likely Regression Surface (From Change Review)
Based on recent modifications, failures likely cluster around:
- Onboarding provisioning + post-onboarding refresh integration.
- Sales/Hiring Google Sheets sync execution paths.
- Dashboard analytics composition endpoints (`/api/analytics/*`) after recent rewires.
- New Hiring date field usage (`appliedAt`) introduced in recent migration + query paths.

## Recommended Immediate Next Steps
1. Inspect backend logs for request IDs around failing endpoints:
   - `/api/plugins/analytics/refresh/sales`
   - `/api/plugins/analytics/refresh/hiring`
   - `/api/hiring/analytics`
   - `/api/analytics/sales-trend`, `/sales-forecast`, `/hiring-funnel`, `/recommendations`
2. Verify production DB schema is fully migrated for latest hiring/sales changes.
3. Add guarded error responses with typed diagnostic codes (not generic 500) for plugin refresh endpoints.
4. Add an integration smoke test that executes:
   - onboarding complete (both plugins)
   - plugin refresh sales+hiring
   - analytics home + hiring + sales endpoint checks
5. Ensure Google Sheets auth/read failures surface actionable UI diagnostics rather than opaque 500s.
