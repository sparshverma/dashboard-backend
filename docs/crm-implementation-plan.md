# CRM Native Integration Implementation Plan

## Objective
Expand the existing SaaS dashboard to include a fully native, production-grade CRM layer. This allows users to track contacts, companies, opportunities (deals), and activities without relying on third-party CRMs like HubSpot or Salesforce.

---

## Phase 1: Database Schema Expansion (Backend)
**Goal:** Establish the foundational relational data models within Prisma, ensuring strict tenant isolation.

### 1.1 Update `prisma/schema.prisma`
Add the following models:
- **`Contact`**: Represents an individual person.
  - Fields: `id`, `tenantId`, `firstName`, `lastName`, `email`, `phone`, `jobTitle`, `companyId`, `createdAt`, `updatedAt`.
  - Indexes: Unique constraints on `tenantId_email`.

- **`Company`**: Represents an account or business entity.
  - Fields: `id`, `tenantId`, `name`, `industry`, `website`, `annualRevenue`, `createdAt`, `updatedAt`.
  - Relationships: 1-to-Many with `Contact`.

- **`Deal` (Opportunity)**: Replaces/Updates `SalesLead`.
  - Fields: `id`, `tenantId`, `name`, `amount`, `currency`, `stage` (e.g., *Lead, Contacted, Proposal, Won, Lost*), `expectedCloseDate`, `contactId`, `companyId`.
  - Relationships: Many-to-1 with `Contact` and `Company`.

- **`Activity`**: Tracks interactions and notes.
  - Fields: `id`, `tenantId`, `type` (*Note, Email, Call, Meeting*), `content`, `authorId` (User), `contactId`, `dealId`, `createdAt`.

### 1.2 Database Migration
- Generate and run the Prisma migration: `npx prisma migrate dev --name init_crm_models`.
- Update repository mock data/seed scripts to include sample CRM records.

---

## Phase 2: CRM API Endpoints (Backend)
**Goal:** Build the secure, tenant-scoped controllers and services in NestJS.

### 2.1 Build API Modules
Create a new `apps/api/src/crm/` directory:
- **Contacts API:** `GET`, `POST`, `PATCH`, `DELETE` `/crm/contacts`. Implement pagination and filtering (e.g., search by name/email).
- **Companies API:** `GET`, `POST`, `PATCH`, `DELETE` `/crm/companies`. 
- **Deals API:** `GET`, `POST`, `PATCH`, `DELETE` `/crm/deals`. Add endpoint to specifically update deal stages: `PATCH /crm/deals/:id/stage`.
- **Activities API:** `GET`, `POST` `/crm/activities`. Filterable by `dealId` or `contactId`.

### 2.2 Security & Access
- Apply `@UseGuards(JwtAuthGuard, RolesGuard)` to all endpoints.
- Ensure every database query strictly includes `where: { tenantId: req.tenantId }`.

---

## Phase 3: Frontend CRM Interface (Next.js)
**Goal:** Build the user-facing pages and components in `apps/web`.

### 3.1 Routing & Navigation
- Add "CRM" to the main sidebar navigation (`DashboardShell.tsx`).
- Create nested routes:
  - `/crm/contacts`
  - `/crm/companies`
  - `/crm/deals`

### 3.2 Key Components
- **Kanban Board (`/crm/deals`):** 
  - Implement a drag-and-drop interface mapping Deals to their respective `stage` columns. 
  - Moving a card triggers a `PATCH` request to update the deal stage in real-time.
- **Data Tables (`/crm/contacts` & `/crm/companies`):**
  - Implement dynamic tables with server-side pagination, sorting, and inline editing.
- **Detail Views (Side-panel or specific route):**
  - When clicking a Deal or Contact, show a split view: Details on the left, and an `ActivityTimeline` component (Notes, Calls) on the right.

---

## Phase 4: Integration with Existing Features
**Goal:** Connect the new CRM models to tasks, ML recommendations, and billing.

### 4.1 ML & AI Scoring Integration
- Update `apps/ml-service/app/train_pipeline.py`.
- Alter the feature extraction to read from the new `Deal` and `Company` models instead of the old `SalesLead` schema.
- Expose a cron job or webhook to periodically update the "AI Win Probability" score on active Deals.

### 4.2 Tasks Integration
- Update the existing `Task` model in Prisma to optionally relate to a `ContactId` or `DealId`.
- Update the `TaskList.tsx` frontend to show which Deal a task is associated with.

### 4.3 Billing Gates
- Enforce plan limits. (e.g., Free tier gets 500 contacts, Starter gets 5000, Pro gets unlimited).
- Gate Advanced CRM Reporting (sales velocity, pipeline forecasting) behind the Pro/Enterprise tiers.

---

## Rollout Sequence
1. **Week 1:** Prisma schema design, migrations, and backend CRUD API development.
2. **Week 2:** Frontend Data Tables (Contacts/Companies) and Detail Views.
3. **Week 3:** Frontend Kanban Board (Deals) and Activity timelines.
4. **Week 4:** ML model retraining, Tasks integration, and pilot UAT testing of the CRM specifically.