import axios from "axios";
import { AiService } from "./ai.service";

jest.mock("axios");

describe("AiService", () => {
  const post = axios.post as jest.Mock;
  const originalMlServiceUrl = process.env.ML_SERVICE_URL;
  const prismaMock = {
    onboardingSession: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    salesLead: {
      findMany: jest.fn().mockResolvedValue([{ id: "lead-1", valueEstimate: 10000, source: "crm", status: "new" }]),
      update: jest.fn().mockResolvedValue({}),
    },
    applicant: {
      findMany: jest.fn().mockResolvedValue([{ id: "app-1", stage: "applied", source: "google-sheets" }]),
      update: jest.fn().mockResolvedValue({}),
    },
  };

  afterEach(() => {
    jest.clearAllMocks();
    delete process.env.OPENROUTER_API_KEY;
    process.env.ML_SERVICE_URL = originalMlServiceUrl;
  });

  it("returns lead and applicant recommendations", async () => {
    process.env.ML_SERVICE_URL = "https://ml.example.com";
    post
      .mockResolvedValueOnce({ data: { top: [{ id: "lead-1", score: 0.8 }] } })
      .mockResolvedValueOnce({ data: { top: [{ id: "app-1", score: 0.7 }] } });

    const service = new AiService(prismaMock as never);
    const result = await service.recommend("tenant-a");

    expect(post).toHaveBeenCalledTimes(2);
    expect(prismaMock.salesLead.findMany).toHaveBeenCalledWith({ where: { tenantId: "tenant-a" } });
    expect(prismaMock.applicant.findMany).toHaveBeenCalledWith({ where: { tenantId: "tenant-a" } });
    expect(prismaMock.salesLead.update).toHaveBeenCalledWith({ where: { id: "lead-1" }, data: { score: 0.8 } });
    expect(prismaMock.applicant.update).toHaveBeenCalledWith({ where: { id: "app-1" }, data: { score: 0.7 } });
    expect(result.tenantId).toBe("tenant-a");
    expect(result.topLeads).toHaveLength(1);
    expect(result.topApplicants).toHaveLength(1);
  });

  it("falls back to heuristic dashboard analysis when OpenRouter is not configured", async () => {
    prismaMock.onboardingSession.findUnique.mockResolvedValue({
      id: "session-1",
      answers: {},
    });

    const service = new AiService(prismaMock as never);
    const result = await service.buildDashboardAnalysis(
      {
        tenantId: "tenant-a",
        salesCurrencyCode: "INR",
        salesTrend: { pipelineValue: 120000, wonValue: 80000, trendPercentage: 12, trendDirection: "up" },
        salesForecast: { forecastRevenue: 150000, weightedPipelineValue: 110000, confidenceScore: 72, trendPercentage: 12, trendDirection: "up" },
        hiringFunnel: { totalApplicants: 12, hireRate: 0.18, byStage: { applied: 10, interview: 2 } },
        topLead: { id: "lead-1", score: 0.9, reason: "Strong pipeline fit" },
      },
      { forceRefresh: true },
    );

    expect(result.source).toBe("heuristic");
    expect(result.salesCurrencyCode).toBe("INR");
    expect(result.summary).toContain("confidence");
    expect(prismaMock.onboardingSession.update).toHaveBeenCalled();
  });
});
