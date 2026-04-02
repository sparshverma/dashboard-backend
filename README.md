# Dashboard SaaS Platform

Production-oriented SaaS dashboard with plugin architecture, AI recommendations, BI visualizations, and multi-tenant billing.

## Services
- `apps/web`: Next.js frontend dashboard
- `apps/api`: NestJS backend API with plugins, auth, billing
- `apps/ml-service`: FastAPI ML scoring service
- `packages/shared`: shared types/contracts
- `infra/k8s`: Kubernetes manifests (deployments, services, autoscaling, monitoring hooks)

## Quick Start
1. Copy `.env.example` to `.env` and fill secrets.
   - Use the key registry in `docs/secret-environment.md`.
2. Start local infra:
   - `docker compose up -d`
3. Install JS dependencies:
   - `pnpm install` or `npm install`
4. Run Prisma migrations (from `apps/api`):
   - `pnpm --filter @dashboard/api prisma:migrate` or `npm run -w @dashboard/api prisma:migrate`
5. Start all services:
   - `pnpm dev` or `npm run dev`

## MVP Feature Map
- Multi-tenant auth (`tenant_id` scoped)
- Sales plugin (API/webhook ingestion)
- Hiring plugin (Google Sheets sync)
- AI scoring for leads and applicants
- BI dashboard + task list
- Stripe plans and trial lifecycle
- Kubernetes deployment with HPA and Prometheus metrics endpoint

## Documentation
- Product docs: `docs/user-guide.md`
- Operations docs: `docs/runbook.md`
- API docs: `apps/api` Swagger at `/api/docs` when running
- Secret setup: `docs/secret-environment.md`
