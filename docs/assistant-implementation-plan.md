# AI Assistant — Implementation Plan

> **Scope:** A data-grounded chatbot that answers natural-language questions about
> the tenant's own sales and hiring data. Uses the same OpenAI key and model
> (`gpt-4o-mini` / `OPENAI_ANALYSIS_MODEL`) already in use for analytics insights.

---

## 1. Architecture Decision: Agentic Tool-Calling (not RAG/Embeddings)

### Why NOT vector RAG

Traditional RAG (embed documents → similarity search → stuff into prompt) is built for
**unstructured text** (PDFs, wikis, emails). The business data here is already in a
**structured Postgres database** with typed columns (`totalValue`, `product`, `channel`,
`recordDate`, etc.). Embedding it into a vector store would:

- Lose precision (approximate nearest-neighbour vs exact SQL)
- Add infrastructure cost (vector DB, embedding API calls)
- Require constant re-indexing on every sync
- Not answer aggregation questions ("what is the total revenue for Wireless Earbuds?")

### Chosen approach: Agentic Tool-Calling loop

```
User question
     │
     ▼
OpenAI (gpt-4o-mini) + tool definitions
     │  decides which tool(s) to call
     ▼
AssistantService executes Prisma query (tenantId-scoped)
     │
     ▼
Tool result injected back into conversation
     │
OpenAI formulates natural-language answer
     │
     ▼
Response returned to user
```

This mirrors how Morgan Stanley, PwC, and ServiceNow deploy agentic RAG in production
over structured enterprise data — the LLM acts as a reasoning layer over exact data tools,
not a similarity search.

---

## 2. Security & Scalability Principles

| Concern | Approach |
|---|---|
| **Tenant isolation** | Every Prisma query includes `WHERE tenantId = ?` enforced server-side |
| **API key safety** | `OPENAI_API_KEY` never leaves the API server; only the backend calls OpenAI |
| **Rate limiting** | Per-tenant token bucket via `@nestjs/throttler` (configurable: 20 req/min) |
| **Prompt injection** | User input sanitised before injection; system prompt asserts data-only scope |
| **Token budget** | Max 10 turns of history passed to OpenAI; older turns summarised |
| **Tool output size** | All tool responses capped at configurable row limit (default 200 rows) |
| **Auth** | Same JWT guard as all other API endpoints — no new auth surface |
| **Audit** | Each chat message persisted to `ChatMessage` table for audit trail |

---

## 3. New Backend Module: `AssistantModule`

### 3.1 Files to create

```
apps/api/src/assistant/
├── assistant.module.ts
├── assistant.controller.ts       POST /assistant/chat
│                                 GET  /assistant/sessions
│                                 DELETE /assistant/sessions/:sessionId
├── assistant.service.ts          orchestration + OpenAI loop
├── assistant-tools.service.ts    Prisma tool implementations
└── assistant.types.ts            shared TypeScript types
```

### 3.2 Prisma model — `ChatMessage`

Add to `schema.prisma`:

```prisma
model ChatMessage {
  id          String   @id @default(uuid())
  tenantId    String
  sessionId   String
  role        String   // "user" | "assistant"
  content     String   @db.Text
  toolCalls   Json?    // raw OpenAI tool_calls array for audit
  createdAt   DateTime @default(now())

  @@index([tenantId, sessionId, createdAt])
  @@index([tenantId, createdAt])
}
```

Run `prisma migrate dev --name add-chat-messages`.

---

## 4. OpenAI Tools Specification

The model is given these tools and chooses which to call:

### `query_sales_summary`
```json
{
  "name": "query_sales_summary",
  "description": "Get total revenue, units sold, record count and top product/channel for a date range. Use this for 'how much did we sell', 'total revenue', 'units sold' questions.",
  "parameters": {
    "dateFrom": "ISO date string (optional)",
    "dateTo":   "ISO date string (optional)",
    "product":  "filter to a specific product name (optional)",
    "channel":  "filter to a specific sales channel (optional)"
  }
}
```

### `query_sales_by_product`
```json
{
  "name": "query_sales_by_product",
  "description": "List all products with their total revenue and units sold, sorted descending. Use for 'which product sells most', 'revenue per product', 'product breakdown'.",
  "parameters": {
    "dateFrom": "(optional)",
    "dateTo":   "(optional)",
    "channel":  "(optional)"
  }
}
```

### `query_sales_by_channel`
```json
{
  "name": "query_sales_by_channel",
  "description": "List all channels with their total revenue and units sold. Use for 'which channel performs best', 'Amazon vs Flipkart'.",
  "parameters": {
    "dateFrom": "(optional)",
    "dateTo":   "(optional)",
    "product":  "(optional)"
  }
}
```

### `query_daily_sales`
```json
{
  "name": "query_daily_sales",
  "description": "Get day-by-day revenue and units sold. Use for 'daily trend', 'best day', 'worst day', 'sales on 2025-04-01'.",
  "parameters": {
    "dateFrom": "(optional)",
    "dateTo":   "(optional)",
    "product":  "(optional)",
    "channel":  "(optional)"
  }
}
```

### `query_monthly_sales`
```json
{
  "name": "query_monthly_sales",
  "description": "Get month-by-month revenue breakdown. Use for 'monthly trend', 'best month', 'year-over-year'.",
  "parameters": {
    "dateFrom": "(optional)",
    "dateTo":   "(optional)",
    "product":  "(optional)",
    "channel":  "(optional)"
  }
}
```

### `query_hiring_summary`
```json
{
  "name": "query_hiring_summary",
  "description": "Get total applicants, hire rate, and pipeline breakdown by stage. Use for 'how many applicants', 'hire rate', 'hiring funnel'.",
  "parameters": {
    "dateFrom": "(optional)",
    "dateTo":   "(optional)"
  }
}
```

### `query_applicants`
```json
{
  "name": "query_applicants",
  "description": "List applicants optionally filtered by stage or source. Use for 'show me hired applicants', 'who applied from LinkedIn'.",
  "parameters": {
    "stage":    "e.g. applied|screening|interview|offer|hired|rejected (optional)",
    "source":   "e.g. LinkedIn (optional)",
    "dateFrom": "(optional)",
    "dateTo":   "(optional)",
    "limit":    "max rows to return (default 20)"
  }
}
```

---

## 5. System Prompt (injected per request)

```
You are a business data assistant for {orgName}. You can ONLY answer questions
using the provided tools which query {orgName}'s actual sales and hiring data.

Facts about this business:
- Currency: {currencyCode}
- Available products: {productList}
- Available channels: {channelList}
- Data range: {earliestDate} to {latestDate}

Rules:
1. NEVER invent numbers. Only use tool results.
2. If a tool returns empty data, say so honestly.
3. Keep answers concise and use the correct currency symbol.
4. Do not discuss competitors, general market data, or anything outside the tools.
5. If the user asks something you cannot answer with the available tools, say what
   you CAN answer instead.
```

This context is assembled fresh per request from the Prisma data (products, channels,
date range) — it costs ~100 tokens and eliminates hallucination.

---

## 6. Conversation Loop (core algorithm)

```typescript
async chat(tenantId: string, sessionId: string, userMessage: string): Promise<string> {
  // 1. Load last 10 messages from DB (token budget)
  const history = await this.loadHistory(tenantId, sessionId, 10);

  // 2. Build system prompt with live tenant context
  const systemPrompt = await this.buildSystemPrompt(tenantId);

  // 3. Assemble OpenAI messages array
  const messages = [
    { role: "system", content: systemPrompt },
    ...history,
    { role: "user", content: userMessage },
  ];

  // 4. Agentic loop — OpenAI may call multiple tools in sequence
  let response = await this.callOpenAi(messages, TOOLS);

  while (response.finish_reason === "tool_calls") {
    const toolResults = await this.executeToolCalls(tenantId, response.tool_calls);
    messages.push(response.message);           // assistant turn with tool_calls
    messages.push(...toolResults);             // tool results
    response = await this.callOpenAi(messages, TOOLS);
  }

  // 5. Persist user + assistant messages
  await this.saveMessage(tenantId, sessionId, "user", userMessage);
  await this.saveMessage(tenantId, sessionId, "assistant", response.content);

  return response.content;
}
```

---

## 7. API Endpoints

| Method | Path | Description |
|---|---|---|
| `POST` | `/assistant/chat` | Send a message, get a response |
| `GET` | `/assistant/sessions` | List chat sessions for the tenant |
| `DELETE` | `/assistant/sessions/:id` | Clear a session's history |

### `POST /assistant/chat` request body
```json
{
  "sessionId": "uuid (created client-side or from GET /sessions)",
  "message": "How many Wireless Earbuds were sold last month?"
}
```

### Response
```json
{
  "sessionId": "uuid",
  "reply": "In April 2026, Wireless Earbuds recorded 1,247 units sold with total revenue of ₹4,85,230.",
  "model": "gpt-4o-mini",
  "toolsUsed": ["query_sales_by_product"]
}
```

---

## 8. Frontend: `ChatWidget` Component

### File: `apps/web/src/components/ChatWidget.tsx`

```
┌─────────────────────────────────┐
│  💬  Data Assistant          ✕  │  ← header
├─────────────────────────────────┤
│                                 │
│  [user bubble]                  │
│  How many units sold last month?│
│                                 │
│       [assistant bubble]        │
│  In April 2026, you sold 3,482  │
│  units with ₹12.3L revenue.     │
│                                 │
├─────────────────────────────────┤
│  [input]              [Send ▶]  │  ← footer
└─────────────────────────────────┘
```

**State:**
- `sessionId` — persisted in `localStorage` per tenant
- `messages: { role, content }[]` — rendered list
- `loading: boolean` — typing indicator (`...` animation)

**Placement:** floating `position: fixed` bubble in bottom-right corner, expands to
a 360×520px panel on click. Accessible via keyboard (`Escape` to close).

---

## 9. Implementation Phases

### Phase A — Backend Core (commit: `feat: assistant-backend`)

| Step | Action |
|---|---|
| A1 | Add `ChatMessage` model to `schema.prisma` → run `prisma migrate dev` |
| A2 | Create `assistant.types.ts` with `ChatMessageDto`, `ChatRequest`, `ChatResponse` |
| A3 | Create `AssistantToolsService` — 7 tool executor methods (all `tenantId`-scoped) |
| A4 | Create `AssistantService` — system prompt factory + agentic loop + history management |
| A5 | Create `AssistantController` — 3 endpoints with `@UseGuards(JwtAuthGuard)`, `@Roles`, `@Throttle` |
| A6 | Register `AssistantModule` in `app.module.ts` |
| A7 | Write unit tests for tool executors (mock Prisma) and the loop logic |

### Phase B — Hardening (commit: `feat: assistant-security`)

| Step | Action |
|---|---|
| B1 | Add `@nestjs/throttler` guard scoped to `/assistant/*` (20 req / 60 s per tenant) |
| B2 | Add token-count guard: reject messages > 2000 characters |
| B3 | Add history summarisation: when session > 10 turns, summarise oldest 5 turns with OpenAI |
| B4 | Add `toolsUsed` audit field to `ChatMessage` (which tools were called) |
| B5 | Add `GET /assistant/health` to confirm OpenAI key is reachable (reuse `isOpenAiConfigured`) |

### Phase C — Frontend (commit: `feat: assistant-widget`)

| Step | Action |
|---|---|
| C1 | Create `ChatWidget.tsx` — floating bubble, slide panel, message list, input |
| C2 | Create `useChatSession` hook — manages `sessionId`, calls `POST /assistant/chat` |
| C3 | Add typing indicator (animated dots while `loading === true`) |
| C4 | Add suggested prompts on empty chat ("What were my top products last month?", "Show me hiring funnel") |
| C5 | Mount `<ChatWidget />` in root layout so it appears on all dashboard pages |
| C6 | Add `NEXT_PUBLIC_ASSISTANT_ENABLED=true` env flag to gate the widget |

---

## 10. Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `OPENAI_API_KEY` | — | Already in use; shared with analytics |
| `OPENAI_ANALYSIS_MODEL` | `gpt-4o-mini` | Already in use; shared with analytics |
| `OPENAI_ANALYSIS_TIMEOUT_MS` | `12000` | Already in use; shared with analytics |
| `ASSISTANT_MAX_HISTORY_TURNS` | `10` | How many past turns to send to OpenAI |
| `ASSISTANT_MAX_TOOL_ROWS` | `200` | Max rows any single tool query may return |
| `NEXT_PUBLIC_ASSISTANT_ENABLED` | `true` | Feature flag for the frontend widget |

No new secrets or infrastructure required.

---

## 11. Testing Strategy

| Layer | What to test |
|---|---|
| `AssistantToolsService` | Each tool method returns correctly shaped data, respects `tenantId` scope, handles empty result |
| `AssistantService` | Agentic loop terminates when `finish_reason === "stop"`, tool results are injected correctly, history is trimmed to N turns |
| `AssistantController` | Auth guard rejects unauthenticated requests; rate limiter returns 429 after threshold |
| Frontend | `useChatSession` hook sends correct body, renders assistant reply, handles network error |

---

## 12. Example Interaction

**User:** _"How many Power Banks were sold and what was the average price per unit?"_

**Agent loop:**
1. OpenAI calls `query_sales_by_product` (no date filter, product = "Power Bank")
2. Tool returns: `{ product: "Power Bank", totalRevenue: 485230, unitsSold: 1247, recordCount: 31 }`
3. OpenAI calculates: 485230 / 1247 = ₹389 avg price
4. Final reply: _"Power Banks recorded 1,247 units sold with total revenue of ₹4,85,230 — an average of ₹389 per unit."_

**User:** _"Which channel sold the most Power Banks?"_

**Agent loop:**
1. OpenAI calls `query_sales_by_channel` (product = "Power Bank")
2. Tool returns: `[{ channel: "Amazon", revenue: 310000, units: 820 }, { channel: "Flipkart", revenue: 175230, units: 427 }]`
3. Final reply: _"Amazon is the top channel for Power Banks with 820 units (₹3,10,000), ahead of Flipkart at 427 units."_

---

## 13. Non-Goals for v1

- No streaming (SSE) — full response returned in one HTTP round-trip
- No file upload / document parsing — data comes from DB only
- No memory across sessions — each session is independent
- No multi-agent collaboration — single agent with tools is sufficient for this data scale
- No vector embeddings / pgvector — structured DB queries are exact and faster
