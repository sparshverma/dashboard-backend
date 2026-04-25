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
  const service = new HiringService(prismaMock as never, ingestionMock as never);

  afterEach(() => {
    jest.clearAllMocks();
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
    expect(result.totalApplicants).toBe(2);
    expect(result.byMonth).toEqual([{ month: "2026-01", count: 2 }]);
  });
});
