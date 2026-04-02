# CRM Implementation To-Do Tracker

Date Started: 2026-03-19
Owner: Platform + Frontend + Data/ML
Status: In Progress

## Sprint 1 (Started)
- [x] Add Prisma CRM models: `CrmCompany`, `CrmContact`, `CrmDeal`, `CrmActivity`.
- [x] Wire CRM module into API app module.
- [x] Create CRM controller/service with tenant-scoped CRUD endpoints.
- [ ] Create and apply migration: `init_crm_models`.
- [ ] Run `prisma generate` and re-run API build validation after migration.

## Sprint 2 (Backend Completion)
- [ ] Add DTO-level validation rules for enum-like fields (`stage`, `activity type`) and URL checks for company website.
- [ ] Add API unit tests for CRM service.
- [ ] Add API integration tests for tenant isolation on CRM endpoints.
- [ ] Add audit logs for create/update/delete CRM actions.
- [ ] Add rate limit exceptions strategy for bulk CRM imports.

## Sprint 3 (Frontend CRM)
- [ ] Add CRM navigation entry in dashboard shell.
- [ ] Add pages: `/crm/contacts`, `/crm/companies`, `/crm/deals`.
- [ ] Build contacts and companies data tables with pagination + search.
- [ ] Build deals pipeline view (kanban-ready API contract first, drag-drop UI second).
- [ ] Add activity timeline UI on contact/deal detail panels.

## Sprint 4 (Production Readiness)
- [ ] Add entitlement rules by plan (Starter/Pro/Enterprise) for CRM limits.
- [ ] Add BI rollups for deal velocity, stage conversion, and forecast totals.
- [ ] Integrate ML scoring for deal win probability from CRM data.
- [ ] Add observability metrics and alerts for CRM endpoints.
- [ ] Add UAT script specific to CRM workflows and sign-off checklist.

## Exit Criteria
- [ ] All CRM endpoints pass unit + integration tests.
- [ ] Frontend workflows pass manual UAT with pilot tenants.
- [ ] No unresolved P0/P1 defects.
- [ ] Rollback path verified for CRM schema migration and release.
