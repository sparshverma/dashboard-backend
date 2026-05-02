# Deployment Checklist

Synthesised from agency-agent playbooks:
- `engineering-devops-automator` — required secrets must be validated at boot, not at first request
- `engineering-sre` — log degraded integrations at startup; a deploy that builds but doesn't migrate is worse than a deploy that fails

---

## GitHub Actions Secrets (Settings → Secrets → Actions)

These must be set **before any deploy succeeds**.

| Secret | Required | Description |
|---|---|---|
| `AZURE_CREDENTIALS` | ✅ Required | Azure service-principal JSON used by `azure/login@v1` |
| `DATABASE_URL` | ✅ Required | Supabase **pooled** connection string (port 6543, pgBouncer). Used at runtime by the API. |
| `DIRECT_URL` | ✅ Required | Supabase **direct** connection string (port **5432**, NOT 6543). Used by `prisma migrate deploy`. If left empty the migration step will fall back to `DATABASE_URL` but migrations may be slower. |
| `JWT_SECRET` | ✅ Required | Signing key for access/refresh JWTs. Must match the value set on the Azure Container App. |

> **How to get Supabase URLs:**
> Dashboard → Project → Settings → Database → Connection string
> - **Pooled** (Transaction mode): `postgresql://postgres.[ref]:[password]@aws-0-[region].pooler.supabase.com:6543/postgres?pgbouncer=true`
> - **Direct**: `postgresql://postgres.[ref]:[password]@db.[ref].supabase.co:5432/postgres`

---

## Azure Container App Secrets (API app)

Set via:
```bash
az containerapp secret set \
  --name api \
  --resource-group rg-dashboard-env \
  --secrets \
    database-url="postgresql://..." \
    direct-url="postgresql://..." \
    jwt-secret="your-secret" \
    google-service-account-json='{"type":"service_account",...}'
```

Then update the environment variable references:
```bash
az containerapp update \
  --name api \
  --resource-group rg-dashboard-env \
  --set-env-vars \
    DATABASE_URL=secretref:database-url \
    DIRECT_URL=secretref:direct-url \
    JWT_SECRET=secretref:jwt-secret \
    GOOGLE_SERVICE_ACCOUNT_JSON=secretref:google-service-account-json
```

| Secret name (Azure) | Env var | Required | Description |
|---|---|---|---|
| `database-url` | `DATABASE_URL` | ✅ Required | Supabase pooled URL |
| `direct-url` | `DIRECT_URL` | ✅ Required | Supabase direct URL for migrations |
| `jwt-secret` | `JWT_SECRET` | ✅ Required | JWT signing key |
| `google-service-account-json` | `GOOGLE_SERVICE_ACCOUNT_JSON` | ⚠️ Optional | Full service-account JSON (single line). Without this, Google Sheets sync falls back to public CSV export only. |
| `stripe-secret-key` | `STRIPE_SECRET_KEY` | ⚠️ Optional | Stripe secret key for billing |
| `stripe-webhook-secret` | `STRIPE_WEBHOOK_SECRET` | ⚠️ Optional | Stripe webhook signature verification |
| `openai-api-key` | `OPENAI_API_KEY` | ⚠️ Optional | OpenAI key for AI recommendations |
| `frontend-url` | `FRONTEND_URL` | ⚠️ Optional | Comma-separated extra CORS origins |

---

## Verifying Secrets Are Set

```bash
# List all secrets on the API container app
az containerapp secret list \
  --name api \
  --resource-group rg-dashboard-env \
  --query "[].name" -o table

# Expected output should include:
# database-url
# direct-url
# jwt-secret
# google-service-account-json  (if Google Sheets sync required)
```

---

## Migration Verification

After `prisma migrate deploy` runs, confirm the schema is up to date:

```bash
# From apps/api/ with DATABASE_URL and DIRECT_URL set:
npx prisma migrate status
# Expected: "Database schema is up to date!"
```

If you see **"The following migration(s) have not yet been applied"**, the deploy failed silently. Re-run the migration step manually or check the `DIRECT_URL` secret (must be the direct port-5432 URL, not the pooled URL).

---

## Google Sheets Integration

For sales and hiring analytics to sync from Google Sheets, **one of the following must be true**:

1. **Preferred — Service account**: Set `GOOGLE_SERVICE_ACCOUNT_JSON` on the Container App with the full JSON key. Share each Google Sheet with the service-account email as **Viewer**.

2. **Fallback — Publish to web**: In Google Sheets → File → Share → Publish to web → CSV. The sync will use the public export URL without credentials.

> Without either option, the analytics endpoints will return empty data and the diagnostics card on the dashboard will show `GOOGLE_SHEETS_PERMISSION_DENIED`.

---

## Startup Readiness Log

On every container start, the API prints an integration-readiness table to stdout:

```
[Startup] Integration readiness:
 ENV                          │ STATUS                  │ NOTE
 ─────────────────────────────┼─────────────────────────┼──────────────────────────────────────────
 DATABASE_URL                 │ ✓ set                   │ Required
 JWT_SECRET                   │ ✓ set                   │ Required
 GOOGLE_SERVICE_ACCOUNT_JSON  │ ✗ missing (degraded)    │ Private Google Sheets sync (falls back to public CSV)
 DIRECT_URL                   │ ✓ configured            │ Prisma direct DB connection for migrations
 STRIPE_SECRET_KEY            │ ✗ missing (degraded)    │ Stripe billing webhooks
 ...
```

Check container logs in Azure Portal → Container App → Log stream to verify all required secrets are present after each deploy.
