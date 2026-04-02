# Deployment Guide: GKE + AWS RDS

## 1. Prerequisites
- GCP project with GKE cluster and Artifact Registry.
- AWS account with PostgreSQL RDS instance.
- Domain and TLS certificate setup for ingress.

## 2. Build and Push Images
- Build images for `web`, `api`, `ml-service`.
- Push to Artifact Registry.
- Update image references in:
  - `infra/k8s/web-deployment.yaml`
  - `infra/k8s/api-deployment.yaml`
  - `infra/k8s/ml-deployment.yaml`

## 3. Configure Managed Secrets
Store these values in GCP Secret Manager and sync them into Kubernetes via `infra/k8s/external-secret.yaml`:
- `DATABASE_URL` pointing to AWS RDS endpoint.
- `JWT_SECRET`
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
- `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_SHEETS_SPREADSHEET_ID`
- `OAUTH_GOOGLE_CLIENT_ID`, `OAUTH_GOOGLE_CLIENT_SECRET`

## 4. Connect GKE to RDS Securely
- Allow inbound from GKE egress IP(s) or use VPN/private connectivity.
- Enable SSL on RDS and use `sslmode=require` in `DATABASE_URL`.

## 5. Deploy
1. `kubectl apply -f infra/k8s/namespace.yaml`
2. `kubectl apply -f infra/k8s/configmap.yaml`
3. `kubectl apply -f infra/k8s/external-secret.yaml`
4. `kubectl apply -f infra/k8s/api-deployment.yaml`
5. `kubectl apply -f infra/k8s/web-deployment.yaml`
6. `kubectl apply -f infra/k8s/ml-deployment.yaml`
7. `kubectl apply -f infra/k8s/hpa.yaml`
8. `kubectl apply -f infra/k8s/ingress.yaml`

## 6. Validate
- API health: `/health`
- Metrics scrape: `/metrics`
- Frontend load and dashboard charts.
- Stripe checkout + webhook flow.
- Google Sheets sync endpoint.
