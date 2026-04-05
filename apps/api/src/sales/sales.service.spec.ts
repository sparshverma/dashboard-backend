import { SalesService } from "./sales.service";

describe("SalesService", () => {
  const prismaMock = {
    onboardingSession: {
      findUnique: jest.fn().mockResolvedValue(null),
    },
    salesLead: {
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
  const service = new SalesService(prismaMock as never, ingestionMock as never);

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("upserts all leads scoped by tenant", async () => {
    const result = await service.ingest("tenant-a", [
      {
        source: "crm",
        externalId: "lead-1",
        companyName: "Acme",
        valueEstimate: 1200,
        status: "new",
      },
    ]);

    expect(prismaMock.salesLead.upsert).toHaveBeenCalledWith({
      where: {
        tenantId_externalId: {
          tenantId: "tenant-a",
          externalId: "lead-1",
        },
      },
      create: {
        tenantId: "tenant-a",
        source: "crm",
        externalId: "lead-1",
        companyName: "Acme",
        valueEstimate: 1200,
        status: "new",
      },
      update: {
        source: "crm",
        externalId: "lead-1",
        companyName: "Acme",
        valueEstimate: 1200,
        status: "new",
      },
    });
    expect(result).toEqual({ jobId: "job-1", status: "completed", totalItems: 1, processed: 1, failed: 0, duplicates: 0 });
  });

  it("computes trends from tenant leads", async () => {
    prismaMock.salesLead.findMany.mockResolvedValue([
      { valueEstimate: 100, status: "new" },
      { valueEstimate: 300, status: "won" },
    ]);

    const trends = await service.trends("tenant-a");

    expect(prismaMock.onboardingSession.findUnique).toHaveBeenCalledWith({
      where: { tenantId: "tenant-a" },
      select: { answers: true },
    });
    expect(prismaMock.salesLead.findMany).toHaveBeenCalledWith({ where: { tenantId: "tenant-a" } });
    expect(trends).toEqual({ totalLeads: 2, pipelineValue: 400, wonValue: 300 });
  });
});
