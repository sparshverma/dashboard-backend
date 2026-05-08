import { SalesService } from "./sales.service";

describe("SalesService", () => {
  const prismaMock = {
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
  const salesSyncMock = {
    refreshConfiguredSalesSource: jest.fn().mockResolvedValue(0),
  };
  const cacheMock = {
    get: jest.fn().mockReturnValue(undefined),
    set: jest.fn(),
    buildKey: jest.fn().mockImplementation((...parts: string[]) => parts.join(":")),
    invalidatePrefix: jest.fn(),
    size: jest.fn().mockReturnValue(0),
  };
  const salesMetricsMock = {
    buildSummary: jest.fn().mockImplementation((leads: Array<{ valueEstimate: number; status: string }>) => ({
      totalLeads: leads.length,
      pipelineValue: leads.reduce((sum, lead) => sum + lead.valueEstimate, 0),
      wonValue: leads.filter((lead) => lead.status === "won").reduce((sum, lead) => sum + lead.valueEstimate, 0),
    })),
    buildBreakdown: jest.fn().mockReturnValue({
      totalLeads: 0,
      pipelineValue: 0,
      wonValue: 0,
      conversionRate: 0,
      byStatus: {},
      bySource: {},
      byMonth: [],
    }),
  };
  const service = new SalesService(prismaMock as never, ingestionMock as never, salesSyncMock as never, salesMetricsMock as never, null as never, cacheMock as never);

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

    expect(salesSyncMock.refreshConfiguredSalesSource).toHaveBeenCalledWith("tenant-a");
    expect(prismaMock.salesLead.findMany).toHaveBeenCalledWith({ where: { tenantId: "tenant-a" } });
    expect(salesMetricsMock.buildSummary).toHaveBeenCalledWith([
      { valueEstimate: 100, status: "new" },
      { valueEstimate: 300, status: "won" },
    ]);
    expect(trends).toEqual({ totalLeads: 2, pipelineValue: 400, wonValue: 300 });
  });
});
