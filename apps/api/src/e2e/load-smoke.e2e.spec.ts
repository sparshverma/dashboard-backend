import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import * as request from "supertest";
import { AppModule } from "../app.module";
import { PrismaService } from "../prisma/prisma.service";
import { BillingService } from "../billing/billing.service";
import { AiService } from "../ai/ai.service";

describe("API load smoke", () => {
  let app: INestApplication;

  const prismaMock = {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    task: { findMany: jest.fn().mockResolvedValue([]), create: jest.fn(), updateMany: jest.fn(), findFirst: jest.fn() },
    salesLead: { findMany: jest.fn().mockResolvedValue([]), upsert: jest.fn() },
    applicant: { findMany: jest.fn().mockResolvedValue([]), upsert: jest.fn() },
    subscription: { upsert: jest.fn() },
    auditLog: { create: jest.fn().mockResolvedValue(undefined) },
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideProvider(BillingService)
      .useValue({ createCheckoutSession: jest.fn(), handleWebhook: jest.fn(), ensureFeatureAccess: jest.fn() })
      .overrideProvider(AiService)
      .useValue({ recommend: jest.fn().mockResolvedValue({ tenantId: "perf", topLeads: [], topApplicants: [] }) })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("handles repeated /health requests within latency target", async () => {
    const latencies: number[] = [];
    for (let i = 0; i < 100; i += 1) {
      const start = performance.now();
      await request(app.getHttpServer()).get("/health").expect(200);
      latencies.push(performance.now() - start);
    }
    latencies.sort((a, b) => a - b);
    const p95 = latencies[Math.max(0, Math.floor(latencies.length * 0.95) - 1)];
    expect(p95).toBeLessThan(350);
  });
});
