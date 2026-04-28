# Reproducible Test Tenant Scenario (SEV2 Sales + Hiring Plugin Remediation)

## Objective
Provide a deterministic, reusable QA script for verifying the fix for the ongoing `500 Internal Server Error` production incident impacting plugin sync and onboarding analytics.

## Tenant Path Definition
**Path:** Signup -> Onboarding (Sales + Hiring scope) -> Configure Google Sheets links -> Reach Dashboard.

## Repro Steps (Manual)

### 1. Setup boundary tenant
1. Navigate to `https://app.zitboard.dev/signup`.
2. Enter a brand-new test email (e.g. `qa+test12345@zitboard.dev`) and password.
3. Complete the standard signup verification to launch Onboarding.

### 2. Onboarding Wizard Execution
1. **Scope Selection:** Select the **`Sales + Hiring`** scope.
2. **Hiring Integration:** Select Google Sheets.
3. Provide the Exact Test Hiring Sheet Link:
   - `https://docs.google.com/spreadsheets/d/1h5s0cX8RhL6UniX3sSBfJcsQ3IYFVbddwtAqV3k6of4/edit?usp=sharing`
4. **Sales Integration:** Select Google Sheets.
5. Provide the Exact Test Sales Sheet Link: 
   - `https://docs.google.com/spreadsheets/d/1kcVfOcqSn0yP4o1HM9L0pM1irOIHVsQ_lEZoJqkD_HA/edit?usp=sharing`
6. Submit Onboarding -> `POST /api/onboarding/complete`. Before remediation, this might timeout; after D1 remediation, expect an HTTP 200 within 8s.

### 3. Route Verifications

Once redirected to the Dashboard `Desktop Home` and `Plugins` pages, verify the newly structured API responses.

#### Scenario A: Trigger Plugin Refresh
1. Navigate to `/plugins` page.
2. Click `Refresh Sales Aggregates`.
   - **Expected Status:** HTTP 200 (or HTTP 200 with typed error payload `{ ok: false, errorCode: "SYNC_FAILED" }`)
   - **Pre-remediation Status:** HTTP 500
3. Click `Refresh Hiring Aggregates`.
   - **Expected Status:** HTTP 200 (or structured typed error)
   - **Pre-remediation Status:** HTTP 500

#### Scenario B: Load Independent Dashboard APIs
1. Navigate to `/`. The UI fetches composition APIs. Notice the logs inside the `Network` tab.
2. Request `GET /api/analytics/sales-trend`
   - **Expected Status:** HTTP 200
   - **Pre-remediation Status:** HTTP 500
3. Request `GET /api/analytics/sales-forecast`
   - **Expected Status:** HTTP 200
   - **Pre-remediation Status:** HTTP 500
4. Request `GET /api/analytics/hiring-funnel`
   - **Expected Status:** HTTP 200
   - **Pre-remediation Status:** HTTP 500
5. Request `GET /api/analytics/recommendations`
   - **Expected Status:** HTTP 200
   - **Pre-remediation Status:** HTTP 500

#### Scenario C: Direct Analytics Panel
1. Navigate to Analytics -> Hiring analytics.
2. Request `GET /api/hiring/analytics`
   - **Expected Status:** HTTP 200 (with data payload or typed `{ok: false, error: "..."}` payload).
   - **Pre-remediation Status:** HTTP 500

## Verification
If all steps above execute without returning a raw `500 Internal Server Error`, the plugin resilience implementations (Workstream C1-C3 + A1 endpoint harding) are working as expected.