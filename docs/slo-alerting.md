# SLO and Alert Routing (Phase 3)

## SLO Targets

### API SLOs
- Availability: 99.9% monthly
- P95 latency: <= 350ms for read endpoints, <= 600ms for write endpoints
- Error budget: 43m 49s/month

### Web SLOs
- Availability: 99.9% monthly
- Core route TTFB P95: <= 800ms
- Dashboard page load P95: <= 2.5s

### ML Service SLOs
- Availability: 99.5% monthly
- `/score/*` latency P95: <= 800ms
- `/train` completion success rate: >= 99% (excluding bad-input 4xx)

### Ingestion SLOs
- Scheduled ingestion success rate: >= 99%
- Freshness: latest successful job <= 30 minutes old
- Retry recovery for transient failures: <= 15 minutes

## Alert Routing Matrix

| Service | Alert Severity | Primary Route | Secondary Route |
|---|---|---|---|
| API | critical/warning | Platform on-call | Eng manager |
| Web | critical/warning | Frontend on-call | Platform on-call |
| ML Service | critical/warning | Data/ML on-call | Platform on-call |
| Ingestion | critical/warning | Data/ML on-call | Platform on-call |

## Triage Rules
- Critical alerts: acknowledge within 10 minutes.
- Warning alerts: acknowledge within 30 minutes.
- If an alert persists > 30 minutes, escalate to engineering manager and incident commander.

## Runbook Entry Points
- API: `docs/runbook.md#incident-response`
- Deployment rollback: `docs/deployment-strategy.md#rollback-sop`
- Backup and restore: `docs/runbook.md#backup-and-recovery`
