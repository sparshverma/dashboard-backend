# API Reference (MVP)

Base URL: `http://localhost:4000`
Headers: `x-tenant-id: <tenant-id>`

## Auth
- `POST /auth/oauth/callback` -> returns JWT access token.
- `GET /auth/me` -> validates bearer token.

## Tasks
- `GET /tasks`
- `POST /tasks` `{ title, description? }`
- `PATCH /tasks/:id` `{ done }`

## Sales Plugin
- `POST /sales/ingest` `{ leads: [] }`
- `GET /sales/trends`
- `GET /sales/top`

## Hiring Plugin
- `POST /hiring/sync` `{ applicants: [] }`
- `POST /hiring/sync/google-sheets` (pulls from configured sheet)
- `GET /hiring/funnel`
- `GET /hiring/top`

## AI
- `GET /ai/recommendations`

## Billing
- `POST /billing/checkout`
- `POST /billing/webhook`

## Monitoring
- `GET /health`
- `GET /metrics`

Swagger UI is available at `/api/docs`.
