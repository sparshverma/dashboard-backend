# Secret Environment Setup

Date: 2026-03-17

## Goal
Define one secure environment pattern for local development and deployment secrets so API keys can be added over time without code changes.

## Local Development
1. Copy `.env.example` to `.env` at the repository root.
2. Fill only keys you need for the features you are actively testing.
3. Never commit `.env`.

## Managed Deployment Secrets
For Kubernetes deployments, secrets are read from external secret management via:
- `infra/k8s/external-secret.yaml`

The synced Kubernetes secret name is:
- `dashboard-secrets`

## Secret Key Registry

### Core Runtime
- `DATABASE_URL`
- `JWT_SECRET`
- `FRONTEND_URL`
- `DASHBOARD_URL`
- `AUTH_CALLBACK_API_BASE`
- `SESSION_COOKIE_DOMAIN`

### OAuth Providers
- `OAUTH_GOOGLE_CLIENT_ID`
- `OAUTH_GOOGLE_CLIENT_SECRET`
- `OAUTH_GOOGLE_CALLBACK_URL`
- `OAUTH_MICROSOFT_CLIENT_ID`
- `OAUTH_MICROSOFT_CLIENT_SECRET`
- `OAUTH_MICROSOFT_TENANT_ID`
- `OAUTH_MICROSOFT_CALLBACK_URL`
- `OAUTH_AUTH0_DOMAIN`
- `OAUTH_AUTH0_CLIENT_ID`
- `OAUTH_AUTH0_CLIENT_SECRET`
- `OAUTH_AUTH0_CALLBACK_URL`
- `OAUTH_CLERK_CLIENT_ID`
- `OAUTH_CLERK_CLIENT_SECRET`
- `OAUTH_CLERK_AUTHORIZE_URL`
- `OAUTH_CLERK_TOKEN_URL`
- `OAUTH_CLERK_USERINFO_URL`
- `OAUTH_CLERK_CALLBACK_URL`

### Stripe
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_PRICE_STARTER`
- `STRIPE_PRICE_PRO`
- `STRIPE_PRICE_ENTERPRISE`

### Google Sheets Plugin
- `GOOGLE_SERVICE_ACCOUNT_JSON`
- `GOOGLE_SHEETS_SPREADSHEET_ID`

### Service URLs and Public Runtime
- `ML_SERVICE_URL`
- `NEXT_PUBLIC_API_URL`
- `NEXT_PUBLIC_DEFAULT_TENANT`
- `FRONTEND_URL`
- `DASHBOARD_URL`
- `AUTH_CALLBACK_API_BASE`
- `SESSION_COOKIE_DOMAIN`

### OpenRouter Dashboard Analysis
- `OPENROUTER_API_KEY`
- `OPENROUTER_BASE_URL`
- `OPENROUTER_MODEL`
- `OPENROUTER_TIMEOUT_MS`

## Vercel
For a Vercel frontend deployment, add environment variables in:
- Vercel Dashboard -> Project -> Settings -> Environment Variables

Minimum recommended Vercel variables:
- `NEXT_PUBLIC_API_URL` = your deployed API origin
- `FRONTEND_URL` = your Vercel app URL
- `DASHBOARD_URL` = your Vercel app URL
- `AUTH_CALLBACK_API_BASE` = your dashboard callback proxy, usually `https://<your-vercel-app>/api`

If you want OpenRouter-powered dashboard narrative analysis, `OPENROUTER_API_KEY` must be available to the API runtime, not exposed in client-side code.

### Auth Session Notes
- Leave `SESSION_COOKIE_DOMAIN` blank for split-domain deployments such as Vercel plus Azure or preview URLs. This keeps cookies host-only.
- Set `SESSION_COOKIE_DOMAIN` only when both apps share a parent domain and you explicitly want cross-subdomain cookies, for example `.zitboard.dev`.
- Prefer provider callback URLs on the dashboard proxy path `https://<dashboard-domain>/api/auth/oauth/<provider>/callback` so cookies are issued on the dashboard origin by default.

## Rotation Policy
- Rotate any key immediately if it is exposed in chat, logs, screenshots, or commits.
- Update secret manager first, then redeploy workloads.
- Avoid hardcoding keys anywhere in source files.
