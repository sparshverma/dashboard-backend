import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { Reflector } from "@nestjs/core";
import axios from "axios";
import * as request from "supertest";
import { AuthController } from "../auth/auth.controller";
import { AuthService } from "../auth/auth.service";
import { AuditService } from "../audit/audit.service";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { OnboardingController } from "../onboarding/onboarding.controller";
import { OnboardingProvisioningService } from "../onboarding/onboarding-provisioning.service";
import { OnboardingService } from "../onboarding/onboarding.service";
import { PrismaService } from "../prisma/prisma.service";

type OnboardingStepRecord = {
  stepKey: string;
  payload: unknown;
  updatedAt: Date;
};

type OnboardingSessionRecord = {
  id: string;
  tenantId: string;
  status: string;
  pluginScope: string | null;
  currentStep: string | null;
  answers: unknown;
  completedAt: Date | null;
  stepResponses: OnboardingStepRecord[];
};

describe("Auth bridge onboarding (integration)", () => {
  let app: INestApplication | undefined;

  const onboardingSessions = new Map<string, OnboardingSessionRecord>();
  const auditLogCreate = jest.fn().mockResolvedValue(undefined);
  const auditLogMock = {
    log: jest.fn().mockResolvedValue(undefined),
  };

  const prismaMock = {
    auditLog: {
      create: auditLogCreate,
    },
    user: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn().mockResolvedValue({ id: "user-1", email: "bridge@example.com", fullName: "Bridge User" }),
    },
    organization: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn(({ where }: { where: { tenantId: string } }) =>
        Promise.resolve({ id: `org-${where.tenantId}`, tenantId: where.tenantId, name: "Bridge Workspace" })),
    },
    membership: {
      upsert: jest.fn().mockResolvedValue({ id: "membership-1" }),
    },
    onboardingSession: {
      findUnique: jest.fn(({ where }: { where: { tenantId?: string; id?: string } }) => {
        if (where.tenantId) {
          return Promise.resolve(onboardingSessions.get(where.tenantId) || null);
        }

        const session = [...onboardingSessions.values()].find((item) => item.id === where.id);
        return Promise.resolve(session || null);
      }),
      upsert: jest.fn(({ where, create, update }: {
        where: { tenantId: string };
        create: Partial<OnboardingSessionRecord>;
        update: Partial<OnboardingSessionRecord>;
      }) => {
        const existing = onboardingSessions.get(where.tenantId);
        if (existing) {
          const next = { ...existing, ...update } as OnboardingSessionRecord;
          onboardingSessions.set(where.tenantId, next);
          return Promise.resolve(next);
        }

        const created: OnboardingSessionRecord = {
          id: `onboarding-${onboardingSessions.size + 1}`,
          tenantId: where.tenantId,
          status: String(create.status || "in_progress"),
          pluginScope: (create.pluginScope as string | null | undefined) || null,
          currentStep: (create.currentStep as string | null | undefined) || null,
          answers: create.answers || {},
          completedAt: (create.completedAt as Date | null | undefined) || null,
          stepResponses: [],
        };
        onboardingSessions.set(where.tenantId, created);
        return Promise.resolve(created);
      }),
      create: jest.fn(({ data }: { data: Partial<OnboardingSessionRecord> & { tenantId: string } }) => {
        const created: OnboardingSessionRecord = {
          id: `onboarding-${onboardingSessions.size + 1}`,
          tenantId: data.tenantId,
          status: String(data.status || "in_progress"),
          pluginScope: (data.pluginScope as string | null | undefined) || null,
          currentStep: (data.currentStep as string | null | undefined) || null,
          answers: data.answers || {},
          completedAt: (data.completedAt as Date | null | undefined) || null,
          stepResponses: [],
        };
        onboardingSessions.set(data.tenantId, created);
        return Promise.resolve(created);
      }),
      update: jest.fn(({ where, data }: { where: { id: string }; data: Partial<OnboardingSessionRecord> }) => {
        const existing = [...onboardingSessions.values()].find((item) => item.id === where.id);
        if (!existing) {
          throw new Error(`Unknown onboarding session ${where.id}`);
        }

        const updated = { ...existing, ...data } as OnboardingSessionRecord;
        onboardingSessions.set(updated.tenantId, updated);
        return Promise.resolve(updated);
      }),
    },
    onboardingStep: {
      upsert: jest.fn(({ where, create, update }: {
        where: { sessionId_stepKey: { sessionId: string; stepKey: string } };
        create: { sessionId: string; stepKey: string; payload: unknown };
        update: { payload: unknown };
      }) => {
        const session = [...onboardingSessions.values()].find((item) => item.id === where.sessionId_stepKey.sessionId);
        if (!session) {
          throw new Error(`Unknown onboarding session ${where.sessionId_stepKey.sessionId}`);
        }

        const existingIndex = session.stepResponses.findIndex((step) => step.stepKey === where.sessionId_stepKey.stepKey);
        const nextStep: OnboardingStepRecord = {
          stepKey: where.sessionId_stepKey.stepKey,
          payload: existingIndex >= 0 ? update.payload : create.payload,
          updatedAt: new Date(),
        };

        if (existingIndex >= 0) {
          session.stepResponses[existingIndex] = nextStep;
        } else {
          session.stepResponses.push(nextStep);
        }

        onboardingSessions.set(session.tenantId, {
          ...session,
          stepResponses: [...session.stepResponses],
        });

        return Promise.resolve(nextStep);
      }),
    },
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController, OnboardingController],
      providers: [
        AuthService,
        OnboardingService,
        JwtAuthGuard,
        RolesGuard,
        Reflector,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
        {
          provide: AuditService,
          useValue: auditLogMock,
        },
        {
          provide: OnboardingProvisioningService,
          useValue: {
            provision: jest.fn().mockResolvedValue({
              sales: { status: "skipped" },
              hiring: { status: "skipped" },
            }),
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  afterEach(() => {
    jest.restoreAllMocks();
    onboardingSessions.clear();
  });

  it("bridges a Supabase signup into cookie auth and a new-tenant onboarding state", async () => {
    jest.spyOn(axios, "get").mockResolvedValue({
      data: {
        email: "bridge@example.com",
        user_metadata: {
          full_name: "Bridge User",
        },
      },
    } as never);

    const bridgeRes = await request(app!.getHttpServer())
      .post("/auth/supabase-login")
      .send({
        accessToken: "supabase-access-token",
        tenantId: "tenant-bridge",
        role: "admin",
        supabaseUrl: "https://example.supabase.co",
        supabaseAnonKey: "public-anon-key",
      })
      .expect(201);

    expect(bridgeRes.headers["set-cookie"]).toEqual(
      expect.arrayContaining([
        expect.stringContaining("dashboard_access_token="),
        expect.stringContaining("dashboard_refresh_token="),
      ]),
    );

    const meRes = await request(app!.getHttpServer())
      .get("/auth/me")
      .set("Cookie", bridgeRes.headers["set-cookie"])
      .expect(200);

    expect(meRes.body.tenantId).toBe("tenant-bridge");
    expect(meRes.body.email).toBe("bridge@example.com");
    expect(meRes.body.role).toBe("admin");

    const onboardingRes = await request(app!.getHttpServer())
      .get("/onboarding/status")
      .set("Cookie", bridgeRes.headers["set-cookie"])
      .set("x-tenant-id", "tenant-bridge")
      .expect(200);

    expect(onboardingRes.body.status).toBe("not_started");
    expect(onboardingRes.body.currentStep).toBe("plugin-selection");
    expect(auditLogMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "auth.supabase.bridge",
        tenantId: "tenant-bridge",
      }),
    );
  });
});
