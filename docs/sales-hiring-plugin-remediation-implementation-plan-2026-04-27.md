# Sales + Hiring Plugin Remediation Implementation Plan (2026-04-27)

## Plan Context
This plan addresses the production failures captured in the live validation report:
- plugin refresh endpoints return HTTP 500
- hiring analytics returns HTTP 500
- dashboard home analytics endpoints return HTTP 500
- sales analytics returns empty datasets after onboarding setup

Reference input:
- docs/sales-hiring-plugin-live-test-report-2026-04-27.md

## Agency-Agent Instruction Basis
This plan is synthesized from these agency-agent playbooks:
- project-management/project-manager-senior.md
  - actionable tasks, realistic scope, explicit acceptance criteria
- engineering/engineering-backend-architect.md
  - schema correctness, API resilience, reliability and observability
- engineering/engineering-incident-response-commander.md
  - severity handling, ownership model, comms cadence, post-mortem closure
- testing/testing-api-tester.md
  - endpoint-level functional/security/performance validation and CI gating

## Objective
Restore onboarding-to-analytics reliability for Sales + Hiring workflows so that:
1. onboarding completion does not lead to generic 500 failures
2. plugin refresh APIs succeed or return typed actionable failures
3. home and hiring analytics endpoints are stable for newly onboarded tenants
4. sales analytics reflects ingested records (or explicit connector errors)

## Severity and Response Model
- Incident class: SEV2 (major functionality degraded for onboarding + analytics journey)
- Immediate response window: same day for endpoint stabilization
- Communication cadence during active remediation:
  - internal engineering updates every 2-4 hours
  - leadership summary at end of day until SEV2 is closed

## Scope
In scope:
- backend API remediation for failing endpoints
- database schema and migration parity validation
- sync diagnostics and graceful degradation contracts
- onboarding provisioning and plugin refresh reliability
- automated regression tests + release gates

Out of scope (separate backlog unless blocking):
- major redesign of onboarding UX
- full connector-platform rewrite
- unrelated auth/provider refactors

## Owners
- Incident Commander: Backend lead on-call
- Technical Lead (API): Platform/backend architect
- Technical Lead (Data): Prisma/migrations owner
- QA Lead: API + E2E owner
- Frontend Lead: dashboard error-state UX owner

## Workstreams and Tasks

## Workstream A: Triage, Observability, and Repro Lockdown
Goal: confirm deterministic root causes for each failing route before code changes.

### A1. Correlate failing routes with structured error logs
- Estimate: 30-45 min
- Owner: Backend lead
- Tasks:
  - Add/enable request ID tracing around these routes:
    - POST /api/plugins/analytics/refresh/sales
    - POST /api/plugins/analytics/refresh/hiring
    - GET /api/hiring/analytics
    - GET /api/analytics/sales-trend
    - GET /api/analytics/sales-forecast
    - GET /api/analytics/hiring-funnel
    - GET /api/analytics/recommendations
  - Capture stack traces and Prisma error codes for each route.
- Acceptance criteria:
  - Each failing endpoint has at least one captured stack trace with root exception type and request ID.

### A2. Freeze and document reproducible test tenant scenario
- Estimate: 30 min
- Owner: QA lead
- Tasks:
  - Reuse one fresh tenant path: signup -> onboarding(both plugins) -> provided links.
  - Save exact repro script and expected/actual route status codes.
- Acceptance criteria:
  - One deterministic repro sequence exists and is attached to incident ticket.

## Workstream B: Schema and Migration Parity (Highest Likelihood Root Cause)
Goal: eliminate production schema drift causing runtime 500s.

### B1. Validate Prisma migration parity in production
- Estimate: 45-60 min
- Owner: Data lead
- Tasks:
  - Compare applied migrations versus current schema models used by failing endpoints.
  - Verify existence of recent fields/tables used in runtime code, including:
    - applicant.appliedAt
    - salesRecord and related sales record aggregate structures
- Acceptance criteria:
  - Drift report produced with explicit missing/extra columns/tables.

### B2. Apply/repair missing migrations safely
- Estimate: 45-60 min
- Owner: Data lead
- Tasks:
  - Apply pending migrations in staging, then production using change window.
  - Run pre/post migration integrity checks.
- Acceptance criteria:
  - No runtime query failures on touched models due to missing schema objects.

### B3. Add startup schema-compatibility guard
- Estimate: 30-45 min
- Owner: Backend lead
- Tasks:
  - Add lightweight startup check for required migrations/schema version.
  - Fail fast with explicit log when API binary and DB are incompatible.
- Acceptance criteria:
  - Deployment with schema mismatch is blocked or explicitly degraded before serving traffic.

## Workstream C: Endpoint Hardening and Error Contracts
Goal: replace generic 500s with stable behavior and actionable diagnostics.

### C1. Harden plugin refresh endpoints
- Estimate: 45-60 min
- Owner: Backend lead
- Tasks:
  - Wrap refresh execution in route-safe typed error mapping.
  - Return structured diagnostic payloads for known sync failures.
  - Preserve 200 with sync result object for recoverable connector failures; reserve 5xx for true server faults.
- Acceptance criteria:
  - Refresh endpoints no longer return generic 500 for connector/read/permission issues.

### C2. Harden hiring analytics endpoint
- Estimate: 45-60 min
- Owner: Backend lead
- Tasks:
  - Guard date filter parsing and Prisma query construction.
  - Add fallback response contract when source sync fails.
- Acceptance criteria:
  - GET /api/hiring/analytics returns valid payload or typed business error, not opaque 500.

### C3. Harden dashboard home analytics composition endpoints
- Estimate: 60 min
- Owner: Backend lead
- Tasks:
  - Add per-component try/catch isolation for sales trend, forecast, hiring funnel, recommendations.
  - Return partial data with component-level health metadata.
- Acceptance criteria:
  - Single component failure does not hard-fail entire dashboard home API surface.

### C4. Add typed sync issue codes in response contracts
- Estimate: 45 min
- Owner: Backend architect
- Tasks:
  - Standardize errorCode/message/sourceKey fields across sales/hiring refresh + analytics surfaces.
- Acceptance criteria:
  - Frontend can reliably distinguish "no data" from "sync failed".

## Workstream D: Onboarding Provisioning and Sync Reliability
Goal: make onboarding completion produce reliable first-run data or explicit status.

### D1. Bound onboarding completion latency
- Estimate: 45 min
- Owner: Backend lead
- Tasks:
  - Add timeout budget for onboarding provisioning path.
  - Split long-running sync into async follow-up job when timeout threshold is exceeded.
- Acceptance criteria:
  - onboarding complete endpoint returns within target SLA (<= 8 seconds p95) while preserving provisioning status visibility.

### D2. Ensure idempotent sync execution and lock safety
- Estimate: 45 min
- Owner: Backend lead
- Tasks:
  - Keep per-tenant sync locks and idempotent upserts across retry paths.
  - Verify no duplicate job growth from repeated refresh clicks.
- Acceptance criteria:
  - Repeated refresh calls do not create duplicate records or race-condition failures.

### D3. Persist sync status snapshots
- Estimate: 60 min
- Owner: Data + backend leads
- Tasks:
  - Persist lastAttemptAt, lastSuccessAt, errorCode, message, importedCount per plugin/source.
  - Surface status for plugin and dashboard consumers.
- Acceptance criteria:
  - Operators and users can inspect latest connector state without reading server logs.

## Workstream E: Frontend Degradation UX
Goal: make failures understandable and recoverable in UI.

### E1. Plugin page diagnostic surfacing
- Estimate: 45 min
- Owner: Frontend lead
- Tasks:
  - Show latest refresh result with source, importedCount, errorCode, message.
  - Keep retry buttons enabled after failed attempts.
- Acceptance criteria:
  - Plugin page clearly indicates failure reason and next user action.

### E2. Analytics panels health-aware empty states
- Estimate: 45 min
- Owner: Frontend lead
- Tasks:
  - Distinguish three states:
    - loading/provisioning
    - empty but healthy
    - sync/config error
- Acceptance criteria:
  - Empty chart state no longer masks connector or backend faults.

### E3. Dashboard home partial-failure rendering
- Estimate: 45 min
- Owner: Frontend lead
- Tasks:
  - Render available widgets even when one analytics sub-call fails.
  - Add compact banner with failing component names.
- Acceptance criteria:
  - Home page remains usable during partial backend degradation.

## Workstream F: QA, API Regression, and Release Gates
Goal: prevent recurrence and gate release by measurable quality checks.

### F1. API regression suite for failing routes
- Estimate: 60 min
- Owner: QA API owner
- Tasks:
  - Add automated tests for all previously failing routes with success and failure-path assertions.
  - Validate typed error contract fields.
- Acceptance criteria:
  - Test suite fails if generic 500 reappears for known business failure paths.

### F2. End-to-end onboarding smoke test
- Estimate: 60 min
- Owner: QA E2E owner
- Tasks:
  - Automated flow: signup -> onboarding(both plugins) -> finish -> plugin refresh -> sales/hiring analytics checks.
- Acceptance criteria:
  - New tenant flow passes end-to-end in staging before production deploy.

### F3. Performance + resilience checks
- Estimate: 45 min
- Owner: QA API owner
- Tasks:
  - Verify p95 latency for onboarding complete and refresh endpoints.
  - Validate endpoint behavior under quick repeated refresh requests.
- Acceptance criteria:
  - Meets defined latency and stability thresholds.

## Milestones
- M0 (same day): A1, A2 complete with root-cause evidence
- M1 (day 1): B1-B3 complete, schema parity confirmed
- M2 (day 1-2): C1-C4 endpoint hardening complete
- M3 (day 2): D1-D3 provisioning reliability complete
- M4 (day 2-3): E1-E3 frontend resilience complete
- M5 (day 3): F1-F3 tests green and release gates approved

## Rollout Plan
1. Deploy to staging with migration + API + UI changes together.
2. Run automated onboarding smoke and API regression suites.
3. Execute manual sanity using provided sales/hiring links.
4. Canary production rollout (small traffic slice or scoped tenant cohort).
5. Monitor for 2 hours:
   - 5xx rate on affected endpoints
   - onboarding completion p95
   - refresh success rate
6. Full rollout after canary criteria pass.

## Rollback Plan
- If canary fails:
  - rollback API deployment immediately
  - rollback UI deployment if contract mismatch appears
  - keep migration rollback only if safe and data-compatible; otherwise forward-fix with hot patch
- Restore degraded mode:
  - keep dashboard operational with partial responses and typed diagnostics

## Success Metrics
- Zero generic 500s on the 7 previously failing routes for 24h post-release
- >= 95% refresh success rate for valid Google Sheets configs
- Onboarding completion p95 <= 8s
- Sales/Hiring analytics render success >= 99% for newly onboarded tenants
- All regression suites passing in CI before production promotion

## Definition of Done
- Critical 500 failures from the live report are resolved or converted to typed, actionable failures.
- New-tenant onboarding with both provided plugin links reaches usable Sales and Hiring analytics behavior.
- Plugin diagnostics are visible and actionable in UI.
- Automated tests cover regressions for all impacted endpoints.
- Incident post-mortem and runbook updates are completed within 48 hours of fix release.
