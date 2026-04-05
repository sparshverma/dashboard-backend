# Onboarding Implementation Task List

## Specification Summary
- Goal: Add a plugin-first onboarding flow with conditional questions for Sales, Hiring, or Both.
- UX requirement: Follow current brand theme using white, teal, and purple tokens.
- Data requirement: Persist onboarding answers for tenant-scoped setup and resume support.
- Agent guidance basis:
  - agency-agents/engineering/engineering-frontend-developer.md
  - agency-agents/project-management/project-manager-senior.md

## Core Responsibilities
1. Build minimal end-to-end functionality before enhancements.
2. Keep branch logic strict: Sales-only, Hiring-only, Both.
3. Ask only hard-required inputs needed for ingestion and CRM basics.
4. Persist onboarding state and completion status.

## Development Tasks

### [x] Task 1: Add onboarding persistence models
- Add tenant-scoped onboarding models in Prisma.
- Include current step, plugin scope, and completion timestamp.
- Include per-step payload storage for resume support.

### [x] Task 2: Create onboarding API module and controller
- Add authenticated tenant-scoped endpoints:
  - GET onboarding/status
  - POST onboarding/start
  - PATCH onboarding/step
  - POST onboarding/complete
- Validate payload shape by step and plugin scope.

### [x] Task 3: Wire onboarding module into app
- Register OnboardingModule in app module imports.
- Ensure existing tenant middleware and guards are respected.

### [x] Task 4: Build onboarding wizard UI
- Create a dedicated onboarding route and page.
- Implement step flow:
  - Plugin selection (required first)
  - Common workspace questions
  - Common CRM questions
  - Sales branch (conditional)
  - Hiring branch (conditional)
  - Review and complete

### [x] Task 5: Add dashboard gating logic
- If onboarding incomplete, redirect to onboarding route.
- If completed, continue to existing dashboard shell.

### [x] Task 6: Apply brand-theme styling
- Use existing CSS variables for white/teal/purple.
- Keep accessibility semantics and keyboard-friendly controls.

### [x] Task 7: Validation and smoke testing
- Verify all three paths: Sales only, Hiring only, Both.
- Verify progress save and resume.
- Verify completion unlocks dashboard.
- Completed in this pass: API and web typecheck, plus file-level diagnostics cleanup.
- Remaining manual QA: click-through verification of all three branch paths in running app.

## Non-Negotiable Required Inputs
- Plugin selection: sales | hiring | both
- Common:
  - Organization name
  - Timezone
- Sales required:
  - source
  - externalId
  - companyName
  - valueEstimate
  - status
- Hiring required:
  - source
  - externalId
  - fullName
  - email
  - stage
- Hiring Google Sheets path required:
  - spreadsheetId
  - service account JSON

## Success Metrics
- First-time onboarding completion rate.
- Time to first successful sales/hiring ingestion run.
- Drop-off rate per step.
- Validation error rate by field.
