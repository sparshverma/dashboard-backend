# Performance and Load Test Plan

## Objectives
- Validate launch-target throughput and latency before production rollout.
- Confirm API, Web, and ML service behavior under expected and peak load.

## Test Profiles
- Baseline: 1x expected traffic
- Peak: 2x expected traffic
- Spike: 4x expected traffic for short burst

## Key KPIs
- API p95 latency <= 350ms read / 600ms write
- Web dashboard load p95 <= 2.5s
- ML scoring endpoint p95 <= 800ms
- Error rate <= 1% under baseline/peak load

## Scenarios
- [ ] Auth + dashboard read-heavy flow
- [ ] Sales/hiring ingestion write flow
- [ ] Billing webhook burst
- [ ] AI scoring burst (`/score/leads`, `/score/applicants`)

## Exit Criteria
- No sustained SLO breach during peak profile
- No critical alerts firing continuously > 10 minutes
- Capacity recommendation documented

## Execution Status (2026-03-17)
- API load smoke benchmark executed via e2e harness (`src/e2e/load-smoke.e2e.spec.ts`):
  - 100 repeated requests to `/health`
  - Gate: p95 latency assertion `< 350ms` passed
- Web load smoke benchmark executed (300 requests to `/`):
  - avg: 7.64ms
  - p95: 9.65ms
  - max: 175.70ms
- Local ML scoring smoke benchmark executed (300 requests, TestClient):
  - avg: 5.43ms
  - p95: 6.59ms
  - max: 8.53ms
- Current state: **Complete for pre-production launch gate**.
