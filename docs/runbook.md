# Operations Runbook

## Local Development
1. `docker compose up -d`
2. `pnpm install` or `npm install`
3. `pnpm --filter @dashboard/api prisma:migrate` or `npm run -w @dashboard/api prisma:migrate`
4. `pnpm dev` or `npm run dev`

## Staging Deployment
1. Merge to `main`.
2. Trigger CD workflow.
3. Validate `/api/docs`, dashboard load, and `/health` endpoints.
4. Follow canary/rollback guidance in `docs/deployment-strategy.md`.

## Incident Response
- If API errors spike:
  1. Check pod logs and Grafana API error panel.
  2. Roll back deployment to last healthy image.
  3. Validate Stripe and plugin sync webhooks.

## Backup and Recovery
- Use managed Postgres daily snapshots.
- Run automation script for backup/restore:
  - `pwsh infra/ops/backup-restore.ps1 -Mode backup -DatabaseUrl "<db-url>" -BackupFile ".\backup.dump"`
  - `pwsh infra/ops/backup-restore.ps1 -Mode restore -DatabaseUrl "<db-url>" -BackupFile ".\backup.dump"`
- Record evidence in `docs/recovery-drill-log.md`.
- Validate restore monthly in staging.

## Security Controls
- Enforce OAuth authentication.
- Verify Stripe signatures.
- Keep tenant isolation tests in CI pipeline.
- Execute go-live checks in `docs/security-test-plan.md`.
