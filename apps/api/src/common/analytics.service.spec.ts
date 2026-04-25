import { AnalyticsService } from "./analytics.service";

describe("Common AnalyticsService", () => {
  const prismaMock = {
    salesLead: {
      findMany: jest.fn(),
    },
    salesRecord: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
    },
    onboardingSession: {
      findUnique: jest.fn(),
    },
  };

  const salesSyncMock = {
    refreshConfiguredSalesSource: jest.fn().mockResolvedValue(0),
    refreshConfiguredSalesRecords: jest.fn().mockResolvedValue(0),
  };

  const salesMetricsMock = {
    buildTrend: jest.fn(),
    buildRecordTrend: jest.fn(),
    buildAggregateBuckets: jest.fn().mockReturnValue([]),
    buildRecordAggregateBuckets: jest.fn().mockReturnValue([]),
  };

  const salesForecastMock = {
    buildForecast: jest.fn(),
  };

  const service = new AnalyticsService(
    prismaMock as never,
    salesSyncMock as never,
    salesMetricsMock as never,
    salesForecastMock as never,
  );

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("returns lead-based sales trend when legacy lead data exists", async () => {
    prismaMock.salesLead.findMany.mockResolvedValue([
      { valueEstimate: 1200, status: "won", source: "crm", createdAt: new Date("2026-04-01T00:00:00.000Z") },
    ]);
    salesMetricsMock.buildTrend.mockReturnValue({
      totalLeads: 1,
      pipelineValue: 1200,
      wonValue: 1200,
      trendPercentage: 0,
      trendDirection: "flat",
      lastMonthValue: 1200,
    });

    const result = await service.getSalesTrend("tenant-a");

    expect(salesSyncMock.refreshConfiguredSalesSource).toHaveBeenCalledWith("tenant-a");
    expect(salesMetricsMock.buildTrend).toHaveBeenCalled();
    expect(salesSyncMock.refreshConfiguredSalesRecords).not.toHaveBeenCalled();
    expect(result).toEqual({
      totalLeads: 1,
      pipelineValue: 1200,
      wonValue: 1200,
      trendPercentage: 0,
      trendDirection: "flat",
      lastMonthValue: 1200,
    });
  });

  it("falls back to transactional sales records when no legacy leads exist", async () => {
    prismaMock.salesLead.findMany.mockResolvedValue([]);
    prismaMock.salesRecord.findMany.mockResolvedValue([
      {
        recordDate: new Date("2026-04-15T00:00:00.000Z"),
        totalValue: 8400,
        categories: [{ categoryName: "services", value: 8400 }],
      },
    ]);
    salesMetricsMock.buildRecordTrend.mockReturnValue({
      totalLeads: 1,
      pipelineValue: 8400,
      wonValue: 8400,
      trendPercentage: 0,
      trendDirection: "flat",
      lastMonthValue: 8400,
    });

    const result = await service.getSalesTrend("tenant-a");

    expect(salesSyncMock.refreshConfiguredSalesRecords).toHaveBeenCalledWith("tenant-a");
    expect(salesMetricsMock.buildRecordTrend).toHaveBeenCalled();
    expect(result).toEqual({
      totalLeads: 1,
      pipelineValue: 8400,
      wonValue: 8400,
      trendPercentage: 0,
      trendDirection: "flat",
      lastMonthValue: 8400,
    });
  });
});
