# Google Sheets Post-Onboarding Sync Implementation Plan

## Issue Summary
- Observed on April 21, 2026 during a live production smoke test on `zitboard.dev`.
- A brand-new user could:
  - sign up successfully
  - reach onboarding successfully
  - choose `Sales + Hiring`
  - save both Google Sheets links successfully
  - finish onboarding successfully
  - land on the dashboard successfully
- The dashboard correctly showed:
  - `Sales source: google-sheets`
  - `Hiring source: google-sheets`
  - both `Sales analytics` and `Hiring analytics` panels
- The analytics pages and home widgets still showed zero records after onboarding.

## Problem Statement
- Onboarding currently persists Google Sheets source configuration, but it does not reliably turn that configuration into imported tenant data.
- As a result, the user experience looks complete while the actual tenant data state is still empty.

## Root Causes Confirmed In Code

### 1. Onboarding completion does not trigger provisioning or initial ingestion
- `apps/api/src/onboarding/onboarding.service.ts`
- `complete()` marks onboarding as completed, but it does not:
  - validate the configured Google Sheets sources
  - trigger initial sync
  - refresh aggregates
  - persist connector health or sync outcome

### 2. Hiring Google Sheets sync does not use the onboarding Google Sheets link
- `apps/api/src/hiring/hiring.service.ts`
- `pullFromGoogleSheets()` reads:
  - `GOOGLE_SHEETS_SPREADSHEET_ID`
  - `GOOGLE_SERVICE_ACCOUNT_JSON`
- It does not read the tenant-specific onboarding value from `hiring-required.googleSheetsLink`.
- This means hiring onboarding can save a link that the sync code never uses.

### 3. Hiring analytics do not attempt Google Sheets ingestion
- `apps/api/src/analytics/analytics.service.ts`
- `getHiringFunnel()` reads applicants already stored in the database.
- There is no tenant-aware Google Sheets sync call before building the hiring funnel.
- `refreshHiringAggregates()` only supports CSV-link bootstrap via `syncHiringApplicantsFromConfiguredCsvLink()`.

### 4. Sales sync can fail silently from the user point of view
- `apps/api/src/common/analytics.service.ts`
- `getSalesTrend()` calls `refreshConfiguredSalesSource()`, which can return `0` even when sync failed.
- `SalesSyncService` captures diagnostics internally, but the dashboard endpoints do not surface those diagnostics to the UI.
- Result: the user sees an empty dashboard instead of a clear connector error.

### 5. There is no shared connector-status model for the dashboard
- The dashboard can display configured source type from onboarding answers.
- It cannot display:
  - last successful sync time
  - last failed sync time
  - sync error code
  - records imported
  - permission or parsing failures

## Target Behavior
- After onboarding is completed with Google Sheets sources:
  - the selected source links are validated
  - an initial tenant-scoped sync is triggered for each selected workflow
  - imported records become available without manual intervention
  - aggregates are refreshed
  - the dashboard shows either data or an actionable sync error
- Hiring and sales should both use the tenant-specific Google Sheets link saved during onboarding.

## Implementation Goals
1. Make onboarding completion provision data sources, not just store answers.
2. Make hiring Google Sheets behavior tenant-aware, matching the sales pattern.
3. Surface sync health so an empty dashboard is distinguishable from a broken connector.
4. Keep the fix incremental and low-risk.

## Proposed Implementation

### Phase 1: Create a tenant-aware hiring Google Sheets connector
Scope:
- Add a hiring equivalent to the sales Google Sheets helper.

Files:
- `apps/api/src/common/hiring-google-sheets.ts` (new)
- `apps/api/src/hiring/hiring.service.ts`

Tasks:
- Read `hiring-required.googleSheetsLink` from onboarding answers.
- Extract spreadsheet ID from the saved URL instead of relying on `GOOGLE_SHEETS_SPREADSHEET_ID`.
- Use the existing Google auth secret path already used by sales.
- Parse applicant rows into a normalized hiring payload.
- Upsert applicants by `tenantId + externalId`.

Acceptance criteria:
- A tenant with `hiring-required.source = google-sheets` can sync from its own saved sheet link.
- The sync logic is no longer tied to one global hiring spreadsheet ID.

### Phase 2: Add explicit onboarding provisioning after completion
Scope:
- Trigger initial sync when onboarding is completed.

Files:
- `apps/api/src/onboarding/onboarding.service.ts`
- `apps/api/src/common/sales-sync.service.ts`
- `apps/api/src/hiring/hiring.service.ts`
- optional new service: `apps/api/src/onboarding/onboarding-provisioning.service.ts`

Tasks:
- After `complete()`, call a provisioning flow for the tenant.
- Provisioning flow should:
  - inspect plugin scope
  - if sales source is `google-sheets`, run sales sync
  - if hiring source is `google-sheets`, run hiring sync
  - refresh sales aggregates after sales sync
  - refresh hiring aggregates after hiring sync
- Do not fail onboarding completion because of transient connector issues.
- Persist the provisioning outcome so the UI can show success or failure.

Recommended behavior:
- `complete()` should return:
  - onboarding completion status
  - provisioning summary per plugin

Acceptance criteria:
- Completing onboarding causes first sync to run automatically.
- A user who finishes onboarding and lands on the dashboard sees either imported data or a clear connector-status message.

### Phase 3: Add connector diagnostics persistence
Scope:
- Make sync state inspectable and user-visible.

Files:
- `apps/api/prisma/schema.prisma`
- migration file
- `apps/api/src/common/*`
- `apps/web/src/components/PluginSetup.tsx`
- `apps/web/src/components/DashboardShell.tsx`

Recommended model:
- Add a tenant-scoped sync status record per plugin and source.

Suggested fields:
- `tenantId`
- `pluginKey`
- `sourceKey`
- `status` (`idle`, `running`, `succeeded`, `failed`)
- `lastAttemptAt`
- `lastSuccessAt`
- `lastErrorCode`
- `lastErrorMessage`
- `lastImportedCount`

Tasks:
- Update sync services to write status on each attempt.
- Update dashboard/plugin UI to show:
  - last sync result
  - imported row count
  - actionable error message for permission or sheet-format problems

Acceptance criteria:
- Empty state is no longer ambiguous.
- Support and QA can tell whether the connector ran and why it failed.

### Phase 4: Surface diagnostics from sales sync paths
Scope:
- Stop hiding sales sync failures behind empty widgets.

Files:
- `apps/api/src/common/analytics.service.ts`
- `apps/api/src/analytics/analytics.service.ts`
- optionally `apps/web/src/components/DashboardWidgetRegistry.tsx`

Tasks:
- Replace plain `refreshConfiguredSalesSource()` usage with diagnostic-aware sync result handling.
- If sync fails:
  - keep API response successful where appropriate
  - include connector health metadata in the response, or expose it via a separate endpoint
- Update UI empty states to prefer:
  - connector error message when sync failed
  - “no data yet” only when sync succeeded but imported nothing

Acceptance criteria:
- A sales sync permission failure does not look identical to an empty but healthy tenant.

### Phase 5: Update hiring aggregate refresh path
Scope:
- Make hiring aggregate generation support Google Sheets, not just CSV links.

Files:
- `apps/api/src/common/analytics.service.ts`

Tasks:
- Extend `refreshHiringAggregates()` to:
  - detect configured hiring source
  - run Google Sheets sync when `source = google-sheets`
  - continue supporting `csv-link`
- Optionally add a shared helper for “sync configured hiring source”.

Acceptance criteria:
- Hiring aggregate refresh works for both supported ingestion paths.

### Phase 6: Improve dashboard UX for first-run provisioning
Scope:
- Avoid confusing empty widgets immediately after onboarding.

Files:
- `apps/web/src/components/DashboardShell.tsx`
- `apps/web/src/components/PluginSetup.tsx`
- optional new component for connector health

Tasks:
- Show a first-run status banner if initial provisioning is still running.
- Show plugin-level success or failure after onboarding completion.
- Add a clear `Retry sync` action for each plugin.

Acceptance criteria:
- The first dashboard visit communicates provisioning state clearly.

## Recommended Delivery Order
1. Build tenant-aware hiring Google Sheets sync.
2. Add onboarding completion provisioning.
3. Add connector-status persistence and UI.
4. Update aggregate refresh logic for hiring.
5. Improve sales diagnostics exposure.
6. Add first-run dashboard UX polish.

## Testing Plan

### Unit Tests
- `onboarding.service.ts`
  - completes onboarding and calls provisioning flow
  - does not block completion on transient sync failure
- sales sync helper
  - valid Google Sheets link
  - invalid link
  - permission denied
  - empty sheet
- hiring Google Sheets helper
  - parses onboarding link correctly
  - imports normalized applicants correctly

### Integration Tests
- `auth -> onboarding -> complete -> dashboard`
- `Sales only` with Google Sheets
- `Hiring only` with Google Sheets
- `Both` with Google Sheets
- verify:
  - onboarding answers persisted
  - sync invoked
  - records created
  - aggregates refreshed
  - sync status persisted

### Manual QA
- New user signup on production-like environment
- Complete onboarding with valid shared Google Sheet links
- Confirm:
  - home dashboard shows non-zero widgets when data exists
  - sales analytics shows imported records
  - hiring analytics shows imported records
  - plugin setup page shows last sync success
- Repeat with an intentionally unauthorized sheet to confirm error messaging

## Risks
- Google Sheets parsing may vary widely across tenant sheet structures.
- Triggering sync inside onboarding completion could slow the completion response.
- Silent partial imports may confuse users unless diagnostics are explicit.

## Mitigations
- Keep provisioning small and bounded.
- If needed, move heavy sync to an async job while still recording status immediately.
- Fail soft on onboarding completion, but fail loud in connector-status reporting.
- Log sync issue codes, not just generic messages.

## Open Decisions
1. Should onboarding completion wait for sync to finish, or should it enqueue a background job and return immediately?
2. Should connector health be returned inline from analytics endpoints or from a dedicated status endpoint?
3. Should hiring Google Sheets support flexible column mapping like sales, or start with a strict schema first?
4. Should we continue using `GOOGLE_SERVICE_ACCOUNT_JSON` only, or add first-class support for Workload Identity Federation later?

## Recommended Answer To The Open Decisions
1. Use a short synchronous first attempt during onboarding completion, then fall back to background retry if needed.
2. Add a dedicated connector-status endpoint to keep analytics contracts stable.
3. Start with a documented required hiring schema, then expand mapping after the first stable release.
4. Keep the current auth mechanism for this fix; treat WIF support as a separate hardening task.

## Definition Of Done
- Completing onboarding with Google Sheets sources triggers tenant-aware sync.
- Hiring Google Sheets uses the saved onboarding link.
- Sales and hiring analytics reflect imported data when the sheets are valid.
- Dashboard and plugin UI show connector health when sync fails.
- Automated coverage exists for both success and failure paths.
