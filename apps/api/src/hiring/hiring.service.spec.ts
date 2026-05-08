import { HiringService } from "./hiring.service";

describe("HiringService", () => {
  const prismaMock = {
    applicant: {
      upsert: jest.fn(),
      findMany: jest.fn(),
    },
  };

  const ingestionMock = {
    submit: jest.fn().mockImplementation(async (tenantId: string, _plugin: string, items: unknown[], upsertFn: Function) => {
      for (const item of items) await upsertFn(tenantId, item);
      return { jobId: "job-1", status: "completed", totalItems: items.length, processed: items.length, failed: 0, duplicates: 0 };
    }),
    getJobs: jest.fn(),
    getJobStats: jest.fn(),
  };
  const cacheMock = {
    get: jest.fn().mockReturnValue(undefined),
    set: jest.fn(),
    buildKey: jest.fn().mockImplementation((...parts: string[]) => parts.join(":")),
    invalidatePrefix: jest.fn(),
    size: jest.fn().mockReturnValue(0),
  };
  const service = new HiringService(prismaMock as never, ingestionMock as never, cacheMock as never);

  let pullSpy: jest.SpyInstance;
  beforeEach(() => {
    pullSpy = jest.spyOn(service, "pullFromGoogleSheets").mockResolvedValue({ imported: 0, source: "google-sheets" });
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  it("upserts applicants scoped by tenant", async () => {
    const result = await service.ingestFromGoogleSheet("tenant-a", [
      {
        source: "google-form",
        externalId: "app-1",
        fullName: "Jane",
        email: "jane@example.com",
        stage: "applied",
        appliedAt: "2026-02-12T10:00:00.000Z",
      },
    ]);

    expect(prismaMock.applicant.upsert).toHaveBeenCalledWith({
      where: {
        tenantId_externalId: {
          tenantId: "tenant-a",
          externalId: "app-1",
        },
      },
      create: {
        tenantId: "tenant-a",
        source: "google-form",
        externalId: "app-1",
        fullName: "Jane",
        email: "jane@example.com",
        stage: "applied",
        appliedAt: new Date("2026-02-12T10:00:00.000Z"),
      },
      update: {
        source: "google-form",
        externalId: "app-1",
        fullName: "Jane",
        email: "jane@example.com",
        stage: "applied",
        appliedAt: new Date("2026-02-12T10:00:00.000Z"),
      },
    });
    expect(result).toEqual({ jobId: "job-1", status: "completed", totalItems: 1, processed: 1, failed: 0, duplicates: 0 });
  });

  it("builds tenant funnel counts", async () => {
    prismaMock.applicant.findMany.mockResolvedValue([
      { stage: "applied" },
      { stage: "interview" },
      { stage: "interview" },
    ]);

    const funnel = await service.funnel("tenant-a");
    expect(funnel.totalApplicants).toBe(3);
    expect(funnel.stageCounts.interview).toBe(2);
  });

  it("auto-syncs before funnel", async () => {
    prismaMock.applicant.findMany.mockResolvedValue([]);
    await service.funnel("tenant-b");
    expect(pullSpy).toHaveBeenCalledWith("tenant-b");
  });

  it("does not auto-sync on analytics read (sync is now background-only)", async () => {
    prismaMock.applicant.findMany.mockResolvedValue([]);
    await service.analytics("tenant-b", {});
    expect(pullSpy).not.toHaveBeenCalled();
  });

  it("auto-syncs before topApplicants", async () => {
    prismaMock.applicant.findMany.mockResolvedValue([]);
    await service.topApplicants("tenant-b");
    expect(pullSpy).toHaveBeenCalledWith("tenant-b");
  });

  it("auto-syncs before exportData", async () => {
    prismaMock.applicant.findMany.mockResolvedValue([]);
    await service.exportData("tenant-b", "json");
    expect(pullSpy).toHaveBeenCalledWith("tenant-b");
  });

  it("returns empty analytics when no applicants exist", async () => {
    prismaMock.applicant.findMany.mockResolvedValue([]);
    const result = await service.analytics("tenant-b", {}) as { totalApplicants: number };
    expect(result.totalApplicants).toBe(0);
    expect(prismaMock.applicant.findMany).toHaveBeenCalled();
  });

  it("filters and buckets analytics by appliedAt when available", async () => {
    prismaMock.applicant.findMany.mockResolvedValue([
      {
        stage: "hired",
        source: "linkedin",
        appliedAt: new Date("2026-01-15T00:00:00.000Z"),
        createdAt: new Date("2026-04-15T00:00:00.000Z"),
      },
      {
        stage: "interview",
        source: "referral",
        appliedAt: null,
        createdAt: new Date("2026-01-20T00:00:00.000Z"),
      },
    ]);

    const result = await service.analytics("tenant-a", {
      dateFrom: "2026-01-01T00:00:00.000Z",
      dateTo: "2026-01-31T23:59:59.999Z",
    });

    expect(prismaMock.applicant.findMany).toHaveBeenCalledWith({
      where: {
        tenantId: "tenant-a",
        OR: [
          {
            appliedAt: {
              gte: new Date("2026-01-01T00:00:00.000Z"),
              lte: new Date("2026-01-31T23:59:59.999Z"),
            },
          },
          {
            appliedAt: null,
            createdAt: {
              gte: new Date("2026-01-01T00:00:00.000Z"),
              lte: new Date("2026-01-31T23:59:59.999Z"),
            },
          },
        ],
      },
    });
    const typed = result as { totalApplicants: number; byMonth: { month: string; count: number }[] };
    expect(typed.totalApplicants).toBe(2);
    expect(typed.byMonth).toEqual([{ month: "2026-01", count: 2 }]);
  });
});
