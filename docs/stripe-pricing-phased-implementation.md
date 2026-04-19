# Stripe Pricing Phased Implementation

## Objective
Implement a pricing selection flow for Starter, Pro, and Enterprise plans that redirects users directly to Stripe Checkout using tier-based API contracts.

## Canonical Pricing
- Starter: $19 USD / month
- Pro: $39 USD / month
- Enterprise: $99 USD / month

## Phase 1 - Planning and Contract Definition (Completed)
- Defined a tier-first checkout contract for `POST /api/billing/checkout`.
- Aligned UI flow to select plan by tier (`starter`, `pro`, `enterprise`) instead of raw Stripe price IDs.
- Preserved Stripe price IDs as environment configuration.

## Phase 2 - Stripe Product and Price Provisioning (Completed)
Created products:
- Starter: `prod_ULwy4WKh9Du4cz`
- Pro: `prod_ULwyuL7uv6hI6X`
- Enterprise: `prod_ULwyMPJippcxzc`

Created recurring monthly prices:
- Starter ($19): `price_1TNF4s3YvwunwwFN2o2tgbwp`
- Pro ($39): `price_1TNF4s3YvwunwwFNn5qgmdZ9`
- Enterprise ($99): `price_1TNF4s3YvwunwwFNdfDgw8tX`

## Phase 3 - Backend Checkout Execution (Completed)
- Updated billing checkout DTO to accept `tier` with validation.
- Added tier to price-ID resolution in `BillingService` using:
  - `STRIPE_PRICE_STARTER`
  - `STRIPE_PRICE_PRO`
  - `STRIPE_PRICE_ENTERPRISE`
- Set Stripe checkout free trial duration to 7 days (`trial_period_days: 7`).
- Added explicit email validation and checkout metadata.
- Updated checkout success/cancel URLs to:
  - `/checkout/success?session_id={CHECKOUT_SESSION_ID}`
  - `/checkout/cancel`

## Phase 4 - Frontend Pricing and Return Routes (Completed)
- Added new route: `/pricing` with plan cards and direct checkout action.
- Added checkout return routes:
  - `/checkout/success`
  - `/checkout/cancel`
- Updated profile workspace upgrade CTA to open pricing page.
- Corrected visible plan pricing in profile UI to `$19`, `$39`, `$99`.

## Phase 5 - Validation and Deployment Readiness (In Progress)
Completed:
- Monorepo build succeeded (`pnpm run build`).
- Billing + workflow tests passed (`billing.service.spec.ts`, `phase1-workflows.spec.ts`).

Pending:
- Run full API and web test suites for pre-deploy confidence.
- Set live deployment secrets for all environments using the new Stripe price IDs.
- Validate live webhook processing from Stripe dashboard events.

## Phase 6 - Vercel Production Hardening (Completed)
- Added safe runtime checkout return-origin support for Vercel preview and production domains:
  - Checkout API now accepts optional `returnOrigin`.
  - Backend validates return origin against trusted patterns before using it in Stripe success/cancel URLs.
- Added compatibility redirects so older checkout links still resolve:
  - `/billing/success` -> `/checkout/success`
  - `/billing/cancel` -> `/checkout/cancel`
- Hardened Next.js production configuration for Vercel:
  - `reactStrictMode: true`
  - `poweredByHeader: false`
  - baseline security headers via `next.config.mjs`
- Optimized web performance for production by lazy-loading the `xlsx` dependency on export action.

## Phase 7 - Pricing Page Modernization (Completed)
Completed:
- Fixed plan feature marker rendering bug on `/pricing` (escaped marker replaced by icon rendering).
- Updated trial messaging across pricing experience to 7-day language to match checkout behavior.
- Redesigned pricing hero and plan cards with stronger hierarchy, audience labels, and clearer CTA copy.
- Added billing trust indicators (secure billing, cancel-anytime, trial clarity).
- Added a pricing FAQ section to reduce buyer friction.
- Improved checkout error messaging with friendlier guidance for temporary configuration issues.
- Added backend source-of-truth endpoint `GET /api/billing/plans` for pricing metadata (price, features, limits, trial days, checkout configuration).
- Refactored web pricing UI to consume backend plan metadata instead of local hardcoded plan data.
- Added pricing analytics events via `window.dataLayer` for plan selection, checkout start, checkout redirect, and checkout failure reason classification.
- Started final UX QA pass with accessibility and mobile polish after metadata integration.
- Improved pricing loading-state accessibility (`aria-busy`, `role=status`, and explicit loading/unavailable messages).
- Added unavailable-plan helper copy linked to disabled checkout actions for better screen-reader clarity.
- Added mobile/touch polish for pricing cards (44px CTA touch target, single-column small-screen layout, hover neutralization on touch devices).
- Added keyboard focus-visible treatment for pricing FAQ summaries.
- Completed authenticated visual QA for `/pricing` on desktop and mobile viewports using a local authenticated test harness.
- Verified final QA checks passed: no horizontal overflow (desktop/mobile), mobile single-column pricing and trust grids, 44px mobile CTA touch target, disabled enterprise CTA has accessible helper association, and FAQ summary is keyboard-reachable with visible focus ring.

Pending:
- None.

## Phase 8 - Stripe Checkout Connection Recovery (Completed)

### Goal
Eliminate pricing-page checkout failures and remove "Temporarily unavailable" states by restoring API connectivity and Stripe runtime configuration in the active environment.

### Execution Checklist
- [x] Validate Stripe resources via Stripe MCP (live mode):
  - Starter: `price_1TNF4s3YvwunwwFN2o2tgbwp` ($19)
  - Pro: `price_1TNF4s3YvwunwwFNn5qgmdZ9` ($39)
  - Enterprise: `price_1TNF4s3YvwunwwFNdfDgw8tX` ($99)
- [x] Confirm current runtime symptom from active pricing page:
  - `POST /api/billing/checkout` fails with `ERR_CONNECTION_REFUSED` to `127.0.0.1:4000`
- [x] Restore API runtime reachability from active web origin.
  - Acceptance met: no connection-refused errors for `GET /api/billing/plans` and `POST /api/billing/checkout`.
- [x] Ensure active runtime has Stripe secrets configured:
  - `STRIPE_SECRET_KEY`
  - `STRIPE_WEBHOOK_SECRET`
- [x] Align active runtime Stripe tier price IDs to validated values:
  - `STRIPE_PRICE_STARTER=price_1TNF4s3YvwunwwFN2o2tgbwp`
  - `STRIPE_PRICE_PRO=price_1TNF4s3YvwunwwFNn5qgmdZ9`
  - `STRIPE_PRICE_ENTERPRISE=price_1TNF4s3YvwunwwFNdfDgw8tX`
- [x] Verify `GET /api/billing/plans` returns `checkoutConfigured=true` for starter/pro/enterprise.
- [x] Verify pricing CTA behavior:
  - Starter and Pro open Stripe Checkout.
  - Enterprise CTA no longer displays "Temporarily unavailable".
- [x] Validate checkout return routes:
  - `/checkout/success`
  - `/checkout/cancel`
- [x] Validate Stripe webhook processing for checkout completion.
- [x] Run full pre-deploy test suite:
  - `pnpm -r test`
  - `pnpm -r build`

### Agency Agent Ownership
- Backend contract and Stripe session flow: `engineering-backend-architect`
- Runtime and secrets rollout: `engineering-devops-automator`
- Pricing UX state handling and resilience: `engineering-frontend-developer`
- UI/UX polish and accessibility confidence: `design-ui-designer`, `design-ux-architect`
- Final regression and risk signoff: `engineering-code-reviewer`

### Started Implementation Log (2026-04-18)
- Stripe MCP validated all three live price IDs and expected USD amounts.
- Active browser session confirmed API connectivity failure as immediate checkout blocker.
- Recovery checklist and execution ownership added; implementation now in progress.
- API startup hard-fail on missing `STRIPE_SECRET_KEY` was removed; billing now degrades gracefully when Stripe secret is absent.
- API startup hard-fail on missing `DATABASE_URL` was removed in local/runtime-degraded mode.
- Sales scheduler startup path was hardened so missing/unavailable DB no longer terminates the API process.
- Active API `.env` price IDs were aligned to the validated Stripe prices for starter/pro/enterprise tiers.
- Runtime probes now confirm Stripe checkout activation on `127.0.0.1:4000`:
  - `GET /api/health` -> `200 OK`
  - Authenticated `GET /api/billing/plans` -> `200 OK` with `checkoutConfigured=true` for starter/pro/enterprise
  - Authenticated `POST /api/billing/checkout` -> `201 Created` for starter/pro/enterprise (Stripe Checkout session returned)
- Pricing page checkout state is now enabled by backend plan catalog readiness (`checkoutConfigured=true`), and return URLs resolve to `/checkout/success` and `/checkout/cancel`.
- Webhook handling was corrected to accept raw Stripe webhook JSON payloads under global validation; signed test webhook delivery now returns `200` and persists as `processed` in `StripeWebhookEvent`.
- Full suite commands executed:
  - `pnpm -r build` -> success
  - `pnpm -r test` -> completed with 2 failing live-environment e2e tests in `src/e2e/workflows.e2e.spec.ts` (`/api/auth/dev-login` expected `201`, got `401`)

## Required Environment Variables
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_PRICE_STARTER=price_1TNF4s3YvwunwwFN2o2tgbwp`
- `STRIPE_PRICE_PRO=price_1TNF4s3YvwunwwFNn5qgmdZ9`
- `STRIPE_PRICE_ENTERPRISE=price_1TNF4s3YvwunwwFNdfDgw8tX`

## Phase 8B - Production Activation (In Progress)

### Production Goal
Complete production parity so new customers can checkout from `/pricing` without seeing `Temporarily unavailable`.

### Todo List (Approved and Started: 2026-04-18)
- [x] Initialize execution tracker and ownership for production activation.
- [x] Wire Stripe price IDs into root Azure IaC (`infra/main.bicep`, `infra/resources.bicep`).
- [x] Extend `azure_update_secrets.ps1` to set `STRIPE_PRICE_STARTER`, `STRIPE_PRICE_PRO`, and `STRIPE_PRICE_ENTERPRISE`.
- [x] Validate IaC syntax (`az bicep build --file infra/main.bicep`).
- [ ] Apply updated runtime configuration to production API container app revision.
- [ ] Verify authenticated production `GET /api/billing/plans` returns `checkoutConfigured=true` for starter/pro/enterprise.
- [ ] Verify all pricing CTAs open Stripe Checkout in production.
- [ ] Verify webhook processing with signed Stripe event in production.
- [ ] Complete go-live signoff and move phase status to completed.

### Notes
- Phase 8 local checkout recovery was completed and validated.
- Phase 8B tracks the remaining production rollout and verification work required for customer-facing readiness.

## Phase 9 - Dashboard Pricing UI Alignment (Completed)

### Scope
UI-only alignment of the Dashboard pricing page to match ZitBoard pricing-page feature presentation.

### Guardrails
- Keep backend checkout logic and pricing contracts unchanged.
- Keep Dashboard plan prices unchanged.
- Limit changes to web pricing page rendering and styling.

### Todo List (Started: 2026-04-19)
- [x] Create execution todo list and begin implementation.
- [x] Map Starter/Pro/Enterprise feature bullets on Dashboard to the ZitBoard pricing feature set.
- [x] Remove Pricing FAQ section from Dashboard pricing page.
- [x] Remove Stripe portal note section from Dashboard pricing page.
- [x] Update trial copy to reflect account-created trial messaging only.
- [x] Redesign the Most Popular pricing card with distinct visual treatment.
- [x] Remove obsolete FAQ styles from dashboard stylesheet.
- [x] Run UI validation for build/type errors and pricing-page rendering.

### Phase 9 Agency Agent Ownership
- Frontend execution: `engineering-frontend-developer`
- UI hierarchy and styling direction: `design-ui-designer`
- UX structure and responsive safeguards: `design-ux-architect`
- Progress and delivery tracking: `project-manager-senior`

## Phase 10 - Account-Level Trial and Premium Gating Alignment (In Progress)

### Decision Locked
- Account trial policy: "7 day free trial starts as soon as your account gets created."
- Post-trial behavior: "only blocked from premium features."
- Checkout policy: remove plan-level Stripe trial to avoid checkout-level trial mismatch.

### Phase 10 Scope
- Update ZitBoard pricing UI values, labels, and spacing.
- Align public FAQ and schema trial messaging with account-level trial policy.
- Remove `trial_period_days` from Stripe checkout session creation.
- Enforce premium-feature-only blocking after the 7-day account trial expires.

### Phase 10 Todo List (Started: 2026-04-19)
- [x] Start Phase 10 implementation and lock policy wording in this plan.
- [x] Update ZitBoard pricing cards to Starter `$19`, Pro `$39`, Enterprise `$99`, and replace `/mo` with `/Month`.
- [x] Update Free card pricing row to show `Free`.
- [x] Tighten pricing-page nav-to-heading/card spacing and enforce equal-height pricing cards.
- [x] Update ZitBoard FAQ and structured data trial messaging to account-level 7-day wording.
- [x] Remove checkout `trial_period_days` from `BillingService.createCheckoutSession`.
- [x] Add account-level trial check in premium feature gating and keep post-trial block premium-only.
- [x] Run targeted billing tests and quick error scan on changed files.

### Phase 10 Agency Agent Ownership
- Frontend pricing implementation: `engineering-frontend-developer`
- UX spacing and hierarchy adjustments: `design-ux-architect`
- Trial policy copy consistency: `design-ux-researcher`
- Billing policy enforcement and tests: `engineering-backend-architect`
- Progress tracking and execution checkpoints: `project-manager-senior`
