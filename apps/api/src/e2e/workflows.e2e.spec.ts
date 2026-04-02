import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import * as request from "supertest";
import { AppModule } from "../app.module";
import { PrismaService } from "../prisma/prisma.service";
import { BillingService } from "../billing/billing.service";
import { AiService } from "../ai/ai.service";

describe("Core workflows (e2e)", () => {
  let app: INestApplication;

  const prismaMock = {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    task: {
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockResolvedValue({ id: "task-1", title: "Test", done: false }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findFirst: jest.fn().mockResolvedValue({ id: "task-1", title: "Test", done: true }),
    },
    salesLead: {
      findMany: jest.fn().mockResolvedValue([{ valueEstimate: 100, status: "won" }]),
      upsert: jest.fn(),
    },
    applicant: {
      findMany: jest.fn().mockResolvedValue([{ stage: "interview" }]),
      upsert: jest.fn(),
    },
    subscription: {
      upsert: jest.fn(),
    },
    auditLog: {
      create: jest.fn().mockResolvedValue(undefined),
    },
  };

  const billingMock = {
    createCheckoutSession: jest.fn().mockResolvedValue({ id: "cs_e2e" }),
    handleWebhook: jest.fn().mockResolvedValue({ received: true }),
    ensureFeatureAccess: jest.fn().mockResolvedValue(undefined),
  };

  const aiMock = {
    recommend: jest.fn().mockResolvedValue({ tenantId: "tenant-a", topLeads: [], topApplicants: [] }),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideProvider(BillingService)
      .useValue(billingMock)
      .overrideProvider(AiService)
      .useValue(aiMock)
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("covers signup, plugins, billing, and dashboard request chain", async () => {
    const login = await request(app.getHttpServer())
      .post("/auth/dev-login")
      .send({
        email: "owner@example.com",
        fullName: "Owner",
        tenantId: "tenant-a",
        role: "owner",
      })
      .expect(201);

    const token = login.body.accessToken as string;

    await request(app.getHttpServer())
      .get("/plugins")
      .set("authorization", `Bearer ${token}`)
      .expect(200);

    await request(app.getHttpServer())
      .post("/billing/checkout")
      .set("authorization", `Bearer ${token}`)
      .send({ priceId: "price_pro", customerEmail: "owner@example.com" })
      .expect(201);

    await request(app.getHttpServer())
      .get("/sales/trends")
      .set("authorization", `Bearer ${token}`)
      .expect(200);

    await request(app.getHttpServer())
      .get("/hiring/funnel")
      .set("authorization", `Bearer ${token}`)
      .expect(200);

    await request(app.getHttpServer())
      .get("/ai/recommendations")
      .set("authorization", `Bearer ${token}`)
      .expect(200);
  });
});
