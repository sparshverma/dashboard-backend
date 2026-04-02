# Data Retention and Deletion Policy

## Scope
Applies to API data, ingestion logs, analytics aggregates, model artifacts, and support metadata.

## Retention Windows
- Operational application data (tenant business records): retained until tenant deletion request.
- Audit/security logs: 365 days.
- Ingestion job logs and metrics: 90 days.
- Export files (CSV/PDF): 30 days.
- ML model artifacts and metadata: keep latest 3 active history versions per tenant/data type.
- Support tickets and metadata: 180 days.

## Deletion Workflow
1. Receive deletion request with tenant verification.
2. Create deletion task with ticket ID and approval.
3. Execute tenant-scoped delete workflow in backend.
4. Remove related export artifacts and model artifacts.
5. Confirm deletion completion and record evidence.

## Control Requirements
- All deletion operations must be tenant-scoped.
- Deletion events must be auditable with request ID, actor, and timestamp.
- Soft-delete retention grace period: 7 days before hard delete (if enabled by plan/compliance).

## Review Cadence
- Policy review every quarter.
- Immediate review after compliance or legal changes.
