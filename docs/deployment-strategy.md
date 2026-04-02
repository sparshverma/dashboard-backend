# Deployment Strategy and Rollback SOP (Phase 3)

## Strategy
Use **canary deployment** in staging and production:
1. Deploy new image to canary (10% traffic).
2. Observe SLO and alert health for 15 minutes.
3. Promote to 50% traffic.
4. Observe for 15 minutes.
5. Promote to 100% traffic.

If ingress-based weighted routing is unavailable, use blue/green style with separate deployments (`api-blue`, `api-green`) and switch service selectors.

## Promotion Gates
- No critical alerts firing for API/Web/ML/Ingestion
- Error rate below SLO threshold
- Smoke checks pass (`/health`, dashboard load, auth flow)
- DB migration safety checks passed in CD pipeline

## Rollback SOP
1. Freeze deployments.
2. Roll back all affected workloads:
   - `kubectl rollout undo deployment/api -n dashboard`
   - `kubectl rollout undo deployment/web -n dashboard`
   - `kubectl rollout undo deployment/ml-service -n dashboard`
3. Confirm rollback health:
   - `kubectl rollout status deployment/api -n dashboard --timeout=180s`
   - `kubectl rollout status deployment/web -n dashboard --timeout=180s`
   - `kubectl rollout status deployment/ml-service -n dashboard --timeout=180s`
4. Validate smoke checks and key user paths.
5. Record incident summary and root cause in release log.

## Staged Rollout Execution Checklist
- [ ] Canary deployed and verified
- [ ] 50% rollout verified
- [ ] 100% rollout verified
- [ ] Post-deploy smoke tests passed
- [ ] No open P0/P1 incidents
