# SaaS Dashboard Implementation Plan

## Proposed Architecture & Tech Stack

**Frontend (Client & BI Visualization):**
- **Framework:** React / Next.js (TypeScript) for a dynamic UI.
- **Styling & Components:** Tailwind CSS with reusable UI components.
- **Visualizations:** Chart.js or D3.js for custom BI dashboards (trend lines, bar charts, conversion funnels).
- **Features:** Dynamic widget-based dashboards (plugins), Task list functionality.

**Backend (Core API & Plugin Architecture):**
- **Framework:** Node.js with Express/NestJS (TypeScript).
- **Database:** PostgreSQL (for complex relational data, BI queries, and multi-tenancy) via Prisma ORM.
- **Architecture:** Monolithic Core with a plugin-based router (easily add Sales/Hiring data endpoints).
- **Security & Billing:** OAuth/JWT for multi-tenant auth, Stripe API for tiered plans/trials.

**Data Integrations & Plugins:**
- **Sales Plugin:** Adapters to ingest via REST APIs or webhooks.
- **Hiring Plugin:** Google Sheets API integration to pull candidate data fed from Google Forms.

**AI & Machine Learning (Recommendations Microservice):**
- **Framework:** Python (FastAPI).
- **Models:** scikit-learn / TensorFlow for lead scoring (Sales) and candidate ranking (Hiring).

**Infrastructure & DevOps:**
- **Containerization:** Docker.
- **Orchestration:** Kubernetes (auto-scaling pods based on traffic).
- **Monitoring:** Prometheus + Grafana metrics.
- **CI/CD:** GitHub Actions for automated testing and deployments (CI/CD).

---

## Step-by-Step Task List

- [x] **1. Finalize Tech Stack & Architecture Design**
- [x] **2. Initialize Workspace & Monorepo Structure:** Next.js frontend, NestJS API, FastAPI ML service, shared package, infra and docs created.
- [x] **3. Setup Database & Multi-Tenancy (PostgreSQL):** Prisma schema with tenant-aware tables and indexes implemented.
- [x] **4. Implement Auth & Stripe Billing:** OAuth callback token flow scaffolded and Stripe checkout/webhook endpoints added.
- [x] **5. Build Core Backend API & Plugin System:** Plugin listing and modular NestJS architecture implemented.
- [x] **6. Develop Sales Data Plugin & APIs:** Ingestion and trend/top-lead endpoints implemented.
- [x] **7. Develop Hiring Data Plugin (Google Sheets):** Manual sync + direct Google Sheets pull sync endpoints implemented.
- [x] **8. Build AI Recommendation Microservice (Python):** FastAPI scoring service and API integration implemented.
- [x] **9. Build React Frontend & Task List:** Interactive dashboard shell and task CRUD list implemented.
- [x] **10. Create BI Dashboards & Visualizations:** Chart.js dashboard views and insight cards implemented.
- [x] **11. Implement CI/CD Deployment Pipelines:** GitHub Actions CI and CD workflow templates created.
- [x] **12. Configure Kubernetes & Monitoring (Grafana):** K8s deployments/services/HPA/ingress and Prometheus/Grafana assets added.
- [x] **13. Write User Documentation & Final Polish:** User guide, runbook, support playbook, and API reference added.

## Launch Inputs Needed

- Fill secrets and IDs in `.env` and `infra/k8s/secret-template.yaml`.
- Set real container image names in `infra/k8s/*-deployment.yaml`.
- Configure domain and TLS cert values in `infra/k8s/ingress.yaml`.
- Provide OAuth provider app credentials and Stripe product/price IDs.

## Post-MVP Launch Readiness

For the full production launch to-do checklist and phased hardening plan, see:
- `docs/launch-readiness-plan.md`
