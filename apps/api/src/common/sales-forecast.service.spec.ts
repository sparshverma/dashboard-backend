import { SalesForecastService } from "./sales-forecast.service";

describe("SalesForecastService", () => {
  const prismaMock = {
    salesLead: {
      findMany: jest.fn(),
    },
    salesRecord: {
      findMany: jest.fn(),
    },
  };

  const salesSyncMock = {
    refreshConfiguredSalesSource: jest.fn().mockResolvedValue(0),
    refreshConfiguredSalesRecords: jest.fn().mockResolvedValue(0),
  };

  const salesMetricsMock = {
    buildTrend: jest.fn(),
  };

  const service = new SalesForecastService(
    prismaMock as never,
    salesSyncMock as never,
    salesMetricsMock as never,
  );

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("falls back to transactional sales records when lead data is absent", async () => {
    prismaMock.salesLead.findMany.mockResolvedValue([]);
    prismaMock.salesRecord.findMany.mockResolvedValue([
      { recordDate: new Date("2026-03-01T00:00:00.000Z"), totalValue: 1000 },
      { recordDate: new Date("2026-04-01T00:00:00.000Z"), totalValue: 1500 },
    ]);

    const result = await service.buildForecast("tenant-a");

    expect(salesSyncMock.refreshConfiguredSalesRecords).toHaveBeenCalledWith("tenant-a");
    expect(result.forecastRevenue).toBeGreaterThan(0);
    expect(result.weightedPipelineValue).toBeGreaterThan(0);
    expect(result.trendDirection).toBe("up");
    expect(result.winningSignals).toHaveLength(3);
  });
});
