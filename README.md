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

## Vercel Deployment
- Set `NEXT_PUBLIC_API_URL` to your deployed API origin, for example `https://api.yourdomain.com`.
- Set `FRONTEND_URL` and `DASHBOARD_URL` to your Vercel app URL, for example `https://your-dashboard-domain.vercel.app`.
- Set `AUTH_CALLBACK_API_BASE` to your dashboard callback proxy, for example `https://your-dashboard-domain.vercel.app/api`.
- Set `OPENROUTER_API_KEY` in your API environment variables (e.g., Azure Container App) to enable OpenRouter-backed dashboard analysis and AI assistant.
- Optional OpenRouter tuning variables:
  - `OPENROUTER_MODEL` (defaults to `google/gemma-4-31b-it`)
  - `OPENROUTER_BASE_URL` (defaults to `https://openrouter.ai/api/v1`)
  - `OPENROUTER_TIMEOUT_MS` (defaults to `30000`)
- If you use the ML endpoints, also set `ML_SERVICE_URL` to the deployed ML service origin.
- Redeploy the frontend after changing `NEXT_PUBLIC_API_URL`; production builds now fail fast when it is missing.

The frontend no longer relies on localhost fallbacks in production. On Vercel, the expected setup is:
1. Frontend on Vercel
2. API deployed at your API domain
3. `NEXT_PUBLIC_API_URL` pointing to that API domain

For auth/session behavior:
- Leave `SESSION_COOKIE_DOMAIN` unset for split-domain deployments such as `*.vercel.app` plus Azure/API hosts. This keeps cookies host-only.
- Set `SESSION_COOKIE_DOMAIN` only when the dashboard and API intentionally share a parent domain, for example `.zitboard.dev`.
- Prefer OAuth callback URLs on the dashboard `/api/auth/.../callback` proxy so session cookies bind to the dashboard origin by default.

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
