# Dashboard Performance — Caching Research & Implementation Plan

**Prepared:** May 2026  
**Status:** Awaiting approval before implementation  
**Scope:** Backend API (`apps/api`) — analytics read path

---

## 1. Executive Summary

The dashboard home page currently makes **4 parallel API calls** on every load, each of which **triggers a full Google Sheets sync** before querying the database. This is the primary cause of slow load times. The fix is a **two-phase caching strategy**:

- **Phase 1 (high impact, zero infrastructure change):** Decouple sync from reads + in-memory TTL cache. Estimated improvement: **80–95% reduction in response time** for repeat visitors.
- **Phase 2 (scalable to thousands of users):** Redis cache layer with tenant-scoped keys. Proven at production scale by Grafana, Metabase, and RevenueCat (1.2 billion daily requests).

---

## 2. Root Cause Analysis — What Is Actually Slow

Profiling the current read path for every dashboard home load reveals three compounding problems:

### Problem 1: Google Sheets sync on every read (the dominant bottleneck)

Every one of the four home-page endpoints triggers a live external HTTP call to the Google Sheets API **before** returning data:

| Endpoint | Sync call triggered |
|---|---|
| `GET /api/sales/monthly` | `salesSync.refreshConfiguredSalesRecords(tenantId)` |
| `GET /api/sales/categories` | `salesSync.refreshConfiguredSalesRecords(tenantId)` |
| `GET /api/sales/schema` | `salesSync.refreshConfiguredSalesRecordsWithDiagnostics(tenantId)` |
| `GET /api/hiring/analytics` | `hiringService._syncIgnoreErrors(tenantId)` |

Google Sheets API calls typically take **500 ms – 2,000 ms** depending on sheet size and network. The `activeSourceSyncs` / `activeRecordsSyncs` Maps prevent concurrent duplicate syncs within a single Node.js process, but **every new HTTP request to the dashboard triggers a fresh sync on completion of the previous one**.

### Problem 2: Triple redundant DB queries per page load

`/sales/monthly`, `/sales/categories`, and `/sales/schema` each independently query `SalesRecord` with the same tenant and date range. The same rows are fetched from Postgres three times per load.

### Problem 3: No response caching at any layer

There are no `Cache-Control` headers, no Redis layer, and no in-memory result store. Every visitor — regardless of how recently the same data was served — pays the full latency cost.

---

## 3. Evidence & Proof from Production Systems

### 3.1 Grafana + Amazon Timestream (direct parallel to this use case)

> *"While initially the size of the query (a month's worth of Timestream data) caused a delay in fully loading this dashboard, a refresh using query caching took **under 100 milliseconds — a 99% decrease** — and required no interaction with the Timestream database."*  
> — Grafana Labs / AWS, [Query caching in Grafana and Amazon Timestream](https://grafana.com/blog/how-grafana-query-caching-and-amazon-timestream-make-dashboards-faster-and-more-cost-effective/)

Grafana's mechanism is identical to what is proposed here: cache key = (data source, query, time range). Subsequent loads with matching parameters are served from cache with no database interaction. **This is exactly the pattern we will apply to `/sales/monthly`, `/sales/categories`, and `/hiring/analytics`.**

### 3.2 Metabase — Adaptive caching policy

Metabase (a widely-deployed analytics dashboard platform) implements three cache invalidation modes in production:

- **Duration policy:** Cache results for N hours; re-query on expiry.
- **Schedule policy:** Invalidate on a cron schedule (hourly/daily/weekly).
- **Adaptive policy:** Cache duration = `avg_query_time × multiplier`. Expensive queries stay cached proportionally longer.

> *"When you view the question for the first time, Metabase will check for stored results. When it doesn't find any, it will query your database, return the results, and store (cache) the results."*  
> — [Metabase caching docs](https://www.metabase.com/docs/latest/configuring-metabase/caching)

The ZitBoard dashboard analytics data (monthly revenue, hiring funnel) has the same characteristics as Metabase's target use case: expensive to compute, infrequently changed, safe to serve slightly stale.

### 3.3 RevenueCat — 1.2 billion daily requests

RevenueCat uses a caching layer to handle over **1.2 billion daily API requests** across their subscription platform. Their three primary caching goals are:

1. **Low latency** — cache hits eliminate backend round-trips
2. **Keep cache servers warm** — frequently accessed data stays in memory
3. **Maintain data consistency** — stale-while-revalidate prevents thundering herds

> *"Caching allows frequently accessed data to be quickly retrieved from fast memory rather than slower backend databases and systems. This can dramatically speed up response times."*  
> — [ByteByteGo analysis of RevenueCat architecture](https://blog.bytebytego.com/p/scaling-to-12-billion-daily-api-requests)

RevenueCat explicitly addresses the **thundering herd** problem (when a cached key expires and all users simultaneously trigger a miss) using a **recache policy**: one client re-populates the cache while others continue using the stale value — identical to the stale-while-revalidate pattern proposed below.

### 3.4 Redis scalability proof

> *"Serving data from memory is often 10 to 100 times faster than hitting disk-based databases, which can slash end-user response times."*  
> — [Redis.io, Guide to Cache Optimization Strategies (2025)](https://redis.io/blog/guide-to-cache-optimization-strategies/)

> *"[CheQ] uses Redis to handle over 10 million transactions across 50+ microservices."*  
> — Redis.io

Redis supports **horizontal clustering** (automatic keyspace sharding across nodes), **master-replica replication** for read scaling, and **active-active geo-distributed deployments**. A single Redis node can serve **100,000+ read operations per second** at sub-millisecond latency.

For ZitBoard's scale (thousands of users, multi-tenant), a single Redis instance handles the load comfortably. Clustering can be added with zero code changes as usage grows.

---

## 4. Recommended Architecture — Three-Layer Caching

```
Browser
  │
  ├── HTTP Cache-Control headers (Layer 3) ────── 60s client-side cache
  │
  ▼
NestJS API
  │
  ├── In-Process TTL Map (Layer 1) ─────────────── ~0ms, per-tenant, 5-min TTL
  │         (deduplicates DB queries within same process)
  │
  ├── Redis Cache-Aside (Layer 2) ───────────────── <1ms, survives restarts, shared across pods
  │
  ├── Background Sync Scheduler ──────────────────── decouples Google Sheets from reads
  │         (replaces on-read sync)
  │
  ▼
Postgres (Prisma) — only queried on cache miss
  │
Google Sheets API — only called by scheduled job (every 5–15 min)
```

### Layer breakdown

| Layer | Tech | Latency | Infra needed | Scope |
|---|---|---|---|---|
| 1 — In-process TTL store | Node.js `Map` | ~0 ms | None | Per API pod |
| 2 — Redis cache-aside | `ioredis` + `@nestjs/cache-manager` | < 1 ms | Redis instance | Shared across pods |
| 3 — HTTP cache headers | `Cache-Control` | Client-side | None | Per-response |
| 4 — Background sync decoupling | `@nestjs/schedule` + `@Cron` | Async, no user impact | None (already have `ThrottlerModule`) | Per-tenant scheduled task |

---

## 5. Implementation Plan

### Phase 1 — Sync decoupling + in-process cache *(no new infrastructure)*

**Estimated load time improvement: 80–95% for repeat loads.**

#### Step 1.1 — Create `AnalyticsCacheService`

A new injectable NestJS service at `src/common/analytics-cache.service.ts` wrapping a `Map<string, {data: unknown, expiresAt: number}>` with tenant-scoped keys and configurable TTL.

```typescript
// Cache key: `{tenantId}:{endpoint}:{dateFrom}:{dateTo}`
// TTL: 5 minutes for analytics, 15 minutes for schema
// Implements: get(), set(), invalidate(tenantId), clear()
```

#### Step 1.2 — Wrap service methods

Wrap `SalesService.monthly()`, `SalesService.categoryDistribution()`, `SalesService.categoryTrends()`, and `HiringService.analytics()` with cache-aside logic:

```
1. Build cache key from (tenantId, dateFrom, dateTo)
2. Check AnalyticsCacheService — if hit, return immediately
3. On miss: run existing DB query
4. Store result in cache with TTL
5. Return result
```

#### Step 1.3 — Decouple Google Sheets sync from reads

Create `src/common/sync-scheduler.service.ts` using `@nestjs/schedule`:

```typescript
@Cron('*/10 * * * *')  // every 10 minutes
async scheduledSync() {
  const activeTenants = await this.prisma.onboardingSession.findMany({...});
  for (const tenant of activeTenants) {
    await this.salesSync.refreshConfiguredSalesRecords(tenant.id);
    await this.hiringService.pullFromGoogleSheets(tenant.id);
    this.analyticsCache.invalidate(tenant.id); // bust cache after sync
  }
}
```

Remove the `await salesSync.refreshConfiguredSalesRecords()` call from `monthly()`, `categoryDistribution()`, `categoryTrends()`, and `schema()` in `SalesService`. Same for `HiringService.analytics()`. The data in Postgres is kept fresh by the scheduler; reads no longer need to trigger an outbound sync.

#### Step 1.4 — Merge redundant DB queries

`/sales/monthly`, `/sales/categories`, and `/sales/schema` all run `SalesRecord.findMany()` with the same filter. Extract a single `SalesService._fetchRecords(tenantId, filters)` private method that checks the cache first, so all three endpoints share one DB round-trip per cache miss.

#### Step 1.5 — Add HTTP cache headers

```typescript
// In SalesController, HiringController:
@Header('Cache-Control', 'private, max-age=60, stale-while-revalidate=300')
```

This instructs the browser to serve the cached response for 60 seconds and revalidate in the background for up to 5 minutes — matching the SWR pattern used by Grafana, Next.js, and Vercel's edge network.

---

### Phase 2 — Redis cache layer *(scales to thousands of users across multiple pods)*

**Required when:** running more than one API pod, or caching needs to survive restarts.

#### Step 2.1 — Add dependencies

```bash
npm install @nestjs/cache-manager cache-manager cache-manager-ioredis-yet ioredis
```

#### Step 2.2 — Register `CacheModule` in `AppModule`

```typescript
CacheModule.registerAsync({
  isGlobal: true,
  useFactory: (configService: ConfigService) => ({
    store: redisStore,
    host: configService.get('REDIS_HOST'),
    port: configService.get('REDIS_PORT'),
    ttl: 300, // 5 minutes default
  }),
  inject: [ConfigService],
})
```

#### Step 2.3 — Replace in-process `Map` with Redis `CacheManager`

Update `AnalyticsCacheService` to inject `CACHE_MANAGER` and use `cacheManager.get()` / `cacheManager.set()`. The rest of the application code is unchanged — only the service implementation swaps.

#### Step 2.4 — Tenant-scoped key namespacing

```
cache key pattern: zitboard:{tenantId}:analytics:{endpoint}:{hash(filters)}
```

On data sync completion, invalidate all keys matching `zitboard:{tenantId}:analytics:*` using Redis key scanning or a tenant tag pattern.

#### Step 2.5 — Thundering herd protection

Implement a **lock-on-miss** pattern: when a cache miss occurs under high concurrency, only one request fetches from the DB; others briefly wait or receive the previous stale value. This matches RevenueCat's "recache policy" and Facebook's Memcache leasing approach documented above.

---

### Phase 3 — Observability *(know the cache is working)*

- Log cache hits/misses per endpoint with tenant context
- Add a `/api/health/cache` endpoint reporting Redis connectivity, key count, and miss rate
- Alert if miss rate exceeds 80% (suggests TTL misconfiguration or sync job failures)

---

## 6. Cache Invalidation Strategy

Analytics data changes only when a Google Sheets sync completes. The invalidation strategy is therefore simple and correct:

```
sync completes → invalidate all cache keys for that tenantId → next read repopulates
```

This avoids the complexity of event-driven invalidation while guaranteeing freshness within one sync cycle (10 minutes by default).

TTL is a safety net, not the primary invalidation mechanism.

---

## 7. Scalability Assessment

| Metric | In-process cache (Phase 1) | Redis cache (Phase 2) |
|---|---|---|
| Users per tenant | ~100 concurrent | Unlimited |
| API pods | Single pod only | Any number (shared cache) |
| Cache survives restart | No | Yes |
| Latency (cache hit) | ~0 ms | < 1 ms |
| Latency (cache miss) | ~50–200 ms (DB only, no Sheets sync) | ~50–200 ms |
| Infrastructure cost | $0 | ~$15–30/mo (Redis Cloud free tier / small instance) |
| Implementation effort | 2–3 days | +1 day on top of Phase 1 |

For context: **Redis Cloud free tier** supports 30 MB RAM — sufficient for thousands of tenant analytics payloads (typical payload ≈ 2–5 KB per tenant per endpoint).

---

## 8. Risk Assessment

| Risk | Probability | Mitigation |
|---|---|---|
| Stale data served after sync | Low | Cache is invalidated immediately on sync completion |
| Sync scheduler fails silently | Medium | Health check endpoint; alert on sync gap > 30 min |
| Redis becomes unavailable | Low | Fallback to direct DB query (graceful degradation) |
| Thundering herd on cold start | Low | Stale-while-revalidate + lock-on-miss pattern |
| Cache key collision across tenants | None | Keys are namespaced by tenantId |

---

## 9. Structured Roadmap

```
Week 1 — Phase 1 (zero infrastructure change)
  ├── Day 1: Create AnalyticsCacheService (in-memory TTL store)
  ├── Day 2: Remove sync-on-read; create SyncSchedulerService (@Cron every 10 min)
  ├── Day 3: Wrap SalesService + HiringService analytics methods with cache-aside
  └── Day 4: Add Cache-Control headers; test with existing test suite

Week 2 — Phase 2 (Redis)
  ├── Day 1: Add ioredis dependencies; provision Redis instance (local or Redis Cloud)
  ├── Day 2: Register CacheModule; update AnalyticsCacheService to use Redis
  └── Day 3: Add observability endpoint + cache miss logging

Week 3 — Phase 3 (Observability & tuning)
  ├── Day 1: Add /health/cache endpoint
  ├── Day 2: Add cache hit/miss metrics to monitoring
  └── Day 3: Tune TTL values based on observed miss rates
```

---

## 10. References

1. Grafana Labs & AWS — [Query caching: 99% load time reduction in production dashboards](https://grafana.com/blog/how-grafana-query-caching-and-amazon-timestream-make-dashboards-faster-and-more-cost-effective/)
2. Metabase — [Caching query results: Duration, Schedule, and Adaptive policies](https://www.metabase.com/docs/latest/configuring-metabase/caching)
3. ByteByteGo — [Scaling to 1.2 Billion Daily API Requests with Caching at RevenueCat](https://blog.bytebytego.com/p/scaling-to-12-billion-daily-api-requests)
4. Redis.io — [Guide to Cache Optimization Strategies (2025)](https://redis.io/blog/guide-to-cache-optimization-strategies/)
5. web.dev — [Stale-While-Revalidate: Serving Cached Content Smartly](https://web.dev/articles/stale-while-revalidate)
