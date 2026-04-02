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
      },
      update: {
        source: "google-form",
        externalId: "app-1",
        fullName: "Jane",
        email: "jane@example.com",
        stage: "applied",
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
});
