# Support Playbook

## Support Channels
- In-app support form
- Email: support@your-domain.com

## Triage Priority
1. P0: production outage, tenant data visibility issue
2. P1: billing failure, plugin sync failure for all tenants
3. P2: single-tenant data mismatch
4. P3: UI defects and feature requests

## Required Ticket Data
- Tenant ID
- User email
- Time window
- Endpoint/page involved
- Screenshot and request ID if available

## In-App Support Capture Metadata
Capture and attach these fields automatically from the support form:
- `tenantId`
- `userId` / `userEmail`
- `sessionId`
- `requestId` (latest failed API call if available)
- `pagePath`
- `featureArea` (`billing`, `sales`, `hiring`, `dashboard`, `auth`)
- `browserUserAgent`
- `submittedAt` (UTC)
- `severityHint` (`p0`, `p1`, `p2`, `p3`)
- `description`

## Escalation
1. Support engineer reproduces issue.
2. Platform engineer checks API logs and Grafana.
3. Data engineer validates ingestion jobs and DB records.
4. Finance ops handles Stripe escalations.
