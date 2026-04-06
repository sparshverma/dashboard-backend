import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { SalesMetricsService } from "./sales-metrics.service";
import { SalesSyncService } from "./sales-sync.service";

type SalesForecastLead = {
  valueEstimate: number;
  status: string;
  createdAt: Date;
};

type SalesForecastResponse = {
  forecastRevenue: number;
  weightedPipelineValue: number;
  confidenceScore: number;
  trendPercentage: number;
  trendDirection: "up" | "down" | "flat";
  winningSignals: Array<{ label: string; value: number }>;
};

const STATUS_WEIGHTS: Record<string, number> = {
  new: 0.15,
  contacted: 0.25,
  qualified: 0.55,
  won: 1,
  lost: 0,
};

@Injectable()
export class SalesForecastService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly salesSync: SalesSyncService,
    private readonly salesMetrics: SalesMetricsService,
  ) {}

  async buildForecast(tenantId: string): Promise<SalesForecastResponse> {
    await this.salesSync.refreshConfiguredSalesSource(tenantId);

    const leads = await this.prisma.salesLead.findMany({
      where: { tenantId },
      select: { valueEstimate: true, status: true, createdAt: true },
    }) as SalesForecastLead[];

    const trend = this.salesMetrics.buildTrend(leads as Array<{ valueEstimate: number; status: string; source: string; createdAt: Date }>);
    const weightedPipelineValue = leads.reduce((sum, lead) => sum + lead.valueEstimate * (STATUS_WEIGHTS[lead.status] ?? 0.2), 0);
    const trendMultiplier = 1 + Math.max(-0.2, Math.min(0.2, trend.trendPercentage / 100)) / 2;
    const forecastRevenue = Number((weightedPipelineValue * trendMultiplier).toFixed(2));
    const confidenceScore = Math.max(
      0,
      Math.min(
        100,
        Math.round(
          45 +
            Math.min(25, trend.trendPercentage / 2) +
            Math.min(20, trend.wonValue > 0 ? (trend.wonValue / Math.max(1, trend.pipelineValue)) * 20 : 0),
        ),
      ),
    );

    return {
      forecastRevenue,
      weightedPipelineValue: Number(weightedPipelineValue.toFixed(2)),
      confidenceScore,
      trendPercentage: trend.trendPercentage,
      trendDirection: trend.trendDirection,
      winningSignals: [
        { label: "pipeline-value", value: Number(trend.pipelineValue.toFixed(2)) },
        { label: "won-value", value: Number(trend.wonValue.toFixed(2)) },
        { label: "weighted-pipeline", value: Number(weightedPipelineValue.toFixed(2)) },
      ],
    };
  }
}