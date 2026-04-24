import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { ThrottlerGuard } from "@nestjs/throttler";
import * as request from "supertest";
import { AppModule } from "../app.module";
import { PrismaService } from "../prisma/prisma.service";
import { BillingService } from "../billing/billing.service";
import { AiService } from "../ai/ai.service";

type TaskRecord = {
  id: string;
  tenantId: string;
  title: string;
  description?: string;
  done: boolean;
  createdAt: Date;
};

describe("Phase 1 workflows (integration)", () => {
  let app: INestApplication;
  const tokenCache = new Map<string, string>();

  const tasks: TaskRecord[] = [];
  const salesByTenant: Record<string, Array<{ valueEstimate: number; status: string }>> = {
    "tenant-a": [{ valueEstimate: 1000, status: "new" }],
    "tenant-b": [{ valueEstimate: 500, status: "won" }],
  };
  const applicantsByTenant: Record<string, Array<{ stage: string }>> = {
    "tenant-a": [{ stage: "applied" }, { stage: "interview" }],
    "tenant-b": [{ stage: "offer" }],
  };

  const prismaMock = {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    task: {
      findMany: jest.fn(({ where }: { where: { tenantId: string } }) =>
        Promise.resolve(tasks.filter((item) => item.tenantId === where.tenantId)),
      ),
      create: jest.fn(({ data }: { data: { tenantId: string; title: string; description?: string; done: boolean } }) => {
        const task: TaskRecord = {
          id: `task-${tasks.length + 1}`,
          tenantId: data.tenantId,
          title: data.title,
          description: data.description,
          done: data.done,
          createdAt: new Date(),
        };
        tasks.push(task);
        return Promise.resolve(task);
      }),
      updateMany: jest.fn(({ where, data }: { where: { id: string; tenantId: string }; data: { done: boolean } }) => {
        let count = 0;
        for (const task of tasks) {
          if (task.id === where.id && task.tenantId === where.tenantId) {
            task.done = data.done;
            count += 1;
          }
        }
        return Promise.resolve({ count });
      }),
      findFirst: jest.fn(({ where }: { where: { id: string; tenantId: string } }) =>
        Promise.resolve(tasks.find((item) => item.id === where.id && item.tenantId === where.tenantId) || null),
      ),
    },
    salesLead: {
      findMany: jest.fn(({ where }: { where: { tenantId: string } }) => Promise.resolve(salesByTenant[where.tenantId] || [])),
      upsert: jest.fn(),
    },
    applicant: {
      findMany: jest.fn(({ where }: { where: { tenantId: string } }) => Promise.resolve(applicantsByTenant[where.tenantId] || [])),
      upsert: jest.fn(),
    },
    onboardingSession: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(null),
    },
    subscription: {
      upsert: jest.fn(),
    },
    auditLog: {
      create: jest.fn().mockResolvedValue(undefined),
    },
  };

  const billingMock = {
    createCheckoutSession: jest.fn().mockResolvedValue({ id: "cs_test", url: "https://checkout.test/session" }),
    handleWebhook: jest.fn().mockResolvedValue({ received: true }),
    ensureFeatureAccess: jest.fn().mockResolvedValue(undefined),
    getPlanCatalog: jest.fn().mockReturnValue({
      trialDays: 7,
      currency: "USD",
      cadence: "month",
      plans: [
        {
          tier: "starter",
          label: "Starter",
          monthlyPriceUsd: 19,
          monthlyPriceLabel: "$19",
          summary: "Starter plan",
          bestFor: "small teams",
          features: ["AI recommendations"],
          limits: { inviteLimit: 10, memberLimit: 10 },
          trialDays: 7,
          checkoutConfigured: true,
        },
      ],
    }),
  };

  const aiMock = {
    recommend: jest.fn().mockResolvedValue({
      tenantId: "tenant-a",
      topLeads: [{ id: "lead-1", score: 0.9, reason: "High conversion" }],
      topApplicants: [{ id: "app-1", score: 0.8, reason: "Role fit" }],
    }),
    buildDashboardAnalysis: jest.fn().mockResolvedValue({
      model: "heuristic-insight-v2",
      summary: "Forecast is steady and confidence is healthy.",
      highlights: ["Pipeline is active."],
      actions: ["Review the top recommendations."],
      riskLevel: "low",
      source: "heuristic",
      generatedAt: "2026-04-24T00:00:00.000Z",
      salesCurrencyCode: "USD",
    }),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideProvider(BillingService)
      .useValue(billingMock)
      .overrideProvider(AiService)
      .useValue(aiMock)
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  async function login(tenantId: string, role: "owner" | "admin" | "member" = "admin") {
    const cacheKey = `${tenantId}:${role}`;
    const cachedToken = tokenCache.get(cacheKey);
    if (cachedToken) {
      return cachedToken;
    }

    const res = await request(app.getHttpServer())
      .post("/auth/dev-login")
      .send({
        email: `${tenantId}@example.com`,
        fullName: tenantId,
        tenantId,
        role,
      })
      .expect(201);

    const token = res.body.accessToken as string;
    tokenCache.set(cacheKey, token);
    return token;
  }

  it("supports signup/login workflow and /auth/me", async () => {
    const token = await login("tenant-a", "owner");

    const me = await request(app.getHttpServer())
      .get("/auth/me")
      .set("authorization", `Bearer ${token}`)
      .expect(200);

    expect(me.body.tenantId).toBe("tenant-a");
    expect(me.body.role).toBe("owner");
  });

  it("sets session cookies on dev-login", async () => {
    const res = await request(app.getHttpServer())
      .post("/auth/dev-login")
      .send({
        email: "cookie-test@example.com",
        fullName: "Cookie Tester",
        tenantId: "tenant-cookie",
        role: "admin",
      })
      .expect(201);

    expect(res.headers["set-cookie"]).toEqual(
      expect.arrayContaining([
        expect.stringContaining("dashboard_access_token="),
        expect.stringContaining("access_token="),
        expect.stringContaining("dashboard_refresh_token="),
        expect.stringContaining("refresh_token="),
      ]),
    );
  });

  it("accepts cookie-backed auth for /auth/me after login and refresh", async () => {
    const loginRes = await request(app.getHttpServer())
      .post("/auth/dev-login")
      .send({
        email: "cookie-roundtrip@example.com",
        fullName: "Cookie Roundtrip",
        tenantId: "tenant-cookie-roundtrip",
        role: "admin",
      })
      .expect(201);

    const initialCookies = loginRes.headers["set-cookie"];
    expect(initialCookies).toEqual(
      expect.arrayContaining([
        expect.stringContaining("dashboard_access_token="),
        expect.stringContaining("dashboard_refresh_token="),
      ]),
    );

    const meBeforeRefresh = await request(app.getHttpServer())
      .get("/auth/me")
      .set("Cookie", initialCookies)
      .expect(200);

    expect(meBeforeRefresh.body.tenantId).toBe("tenant-cookie-roundtrip");

    const refreshRes = await request(app.getHttpServer())
      .post("/auth/refresh")
      .set("Cookie", initialCookies)
      .send({})
      .expect(200);

    const refreshedCookies = refreshRes.headers["set-cookie"];
    expect(refreshedCookies).toEqual(
      expect.arrayContaining([
        expect.stringContaining("dashboard_access_token="),
        expect.stringContaining("dashboard_refresh_token="),
      ]),
    );

    const meAfterRefresh = await request(app.getHttpServer())
      .get("/auth/me")
      .set("Cookie", refreshedCookies)
      .expect(200);

    expect(meAfterRefresh.body.tenantId).toBe("tenant-cookie-roundtrip");
  });

  it("blocks cross-tenant task modification attempts (tenant isolation negative test)", async () => {
    const tokenA = await login("tenant-a", "admin");
    const tokenB = await login("tenant-b", "admin");

    const created = await request(app.getHttpServer())
      .post("/tasks")
      .set("authorization", `Bearer ${tokenA}`)
      .set("x-tenant-id", "tenant-a")
      .send({ title: "Tenant A task" })
      .expect(201);

    const attempt = await request(app.getHttpServer())
      .patch(`/tasks/${created.body.id}`)
      .set("authorization", `Bearer ${tokenB}`)
      .set("x-tenant-id", "tenant-b")
      .send({ done: true })
      .expect(200);

    expect(attempt.body.id).toBeUndefined();

    const listA = await request(app.getHttpServer())
      .get("/tasks")
      .set("authorization", `Bearer ${tokenA}`)
      .set("x-tenant-id", "tenant-a")
      .expect(200);

    expect(listA.body).toHaveLength(1);
    expect(listA.body[0].done).toBe(false);
  });

  it("runs plugin sync, billing, and dashboard API workflows", async () => {
    const token = await login("tenant-a", "admin");

    const plugins = await request(app.getHttpServer())
      .get("/plugins")
      .set("authorization", `Bearer ${token}`)
      .set("x-tenant-id", "tenant-a")
      .expect(200);
    expect(plugins.body.length).toBeGreaterThan(0);

    await request(app.getHttpServer())
      .post("/billing/checkout")
      .set("authorization", `Bearer ${token}`)
      .set("x-tenant-id", "tenant-a")
      .send({ tier: "pro", customerEmail: "owner@example.com" })
      .expect(201);
    expect(billingMock.createCheckoutSession).toHaveBeenCalled();

    const plansResponse = await request(app.getHttpServer())
      .get("/billing/plans")
      .set("authorization", `Bearer ${token}`)
      .set("x-tenant-id", "tenant-a")
      .expect(200);
    expect(plansResponse.body).toEqual(expect.objectContaining({ trialDays: 7 }));
    expect(billingMock.getPlanCatalog).toHaveBeenCalled();

    await request(app.getHttpServer())
      .get("/sales/trends")
      .set("authorization", `Bearer ${token}`)
      .set("x-tenant-id", "tenant-a")
      .expect(200);

    await request(app.getHttpServer())
      .get("/hiring/funnel")
      .set("authorization", `Bearer ${token}`)
      .set("x-tenant-id", "tenant-a")
      .expect(200);

    await request(app.getHttpServer())
      .get("/ai/recommendations")
      .set("authorization", `Bearer ${token}`)
      .set("x-tenant-id", "tenant-a")
      .expect(200);

    const list = await request(app.getHttpServer())
      .get("/tasks")
      .set("authorization", `Bearer ${token}`)
      .set("x-tenant-id", "tenant-a")
      .expect(200);

    expect(Array.isArray(list.body)).toBe(true);
  });
});
