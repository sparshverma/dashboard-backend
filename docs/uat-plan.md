# UAT Plan (Pilot Tenant Cohort)

## Pilot Cohort
- Minimum 2 pilot tenants
- Include one sales-heavy tenant and one hiring-heavy tenant

## UAT Scenarios
- [ ] Sign in and session refresh
- [ ] Dashboard load and tab navigation
- [ ] Sales ingestion and trend visibility
- [ ] Hiring sync and funnel updates
- [ ] Billing checkout and webhook state update
- [ ] AI recommendations rendering
- [ ] Role-based access control checks

## Exit Criteria
- No unresolved P0/P1 defects
- All critical paths pass for both pilot tenants
- Product + engineering sign-off recorded

## Execution Status (2026-03-17)
- Automated rehearsal coverage executed via:
  - `apps/api/src/e2e/workflows.e2e.spec.ts`
  - `apps/web/src/components/DashboardShell.spec.tsx`
  - `apps/web/src/components/TaskList.spec.tsx`
- Pilot tenant cohort execution: **Pending** (requires staging tenants + business users).
- Current state: **Started, not complete**.
