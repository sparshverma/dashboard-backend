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

### OpenAI Dashboard Analysis
- `OPENAI_API_KEY`
- `OPENAI_BASE_URL`
- `OPENAI_ANALYSIS_MODEL`
- `OPENAI_ANALYSIS_TIMEOUT_MS`

## Vercel
For a Vercel frontend deployment, add environment variables in:
- Vercel Dashboard -> Project -> Settings -> Environment Variables

Minimum recommended Vercel variables:
- `NEXT_PUBLIC_API_URL` = your deployed API origin
- `FRONTEND_URL` = your Vercel app URL
- `DASHBOARD_URL` = your Vercel app URL
- `OPENAI_API_KEY` = your OpenAI secret key

If you want OpenAI-powered dashboard narrative analysis, `OPENAI_API_KEY` must be available to the API runtime, not exposed in client-side code.

## Rotation Policy
- Rotate any key immediately if it is exposed in chat, logs, screenshots, or commits.
- Update secret manager first, then redeploy workloads.
- Avoid hardcoding keys anywhere in source files.
