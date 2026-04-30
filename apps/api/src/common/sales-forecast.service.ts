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

type SalesForecastRecord = {
  recordDate: Date;
  totalValue: number;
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

    if (leads.length > 0) {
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

    try {
      await this.salesSync.refreshConfiguredSalesRecords(tenantId);
    } catch {
      // Continue with whatever transaction data is already stored locally.
    }

    let records: SalesForecastRecord[] = [];
    try {
      records = await this.prisma.salesRecord.findMany({
        where: { tenantId },
        select: { recordDate: true, totalValue: true },
      }) as SalesForecastRecord[];
    } catch {
      // SalesRecord table not yet migrated — return empty forecast
    }

    return this.buildRecordForecast(records);
  }

  private buildRecordForecast(records: SalesForecastRecord[]): SalesForecastResponse {
    if (records.length === 0) {
      return {
        forecastRevenue: 0,
        weightedPipelineValue: 0,
        confidenceScore: 0,
        trendPercentage: 0,
        trendDirection: "flat",
        winningSignals: [],
      };
    }

    const monthlyTotals = new Map<string, number>();
    for (const record of records) {
      const period = record.recordDate.toISOString().slice(0, 7);
      monthlyTotals.set(period, (monthlyTotals.get(period) ?? 0) + record.totalValue);
    }

    const orderedPeriods = [...monthlyTotals.entries()].sort(([left], [right]) => left.localeCompare(right));
    const monthlyValues = orderedPeriods.map(([, value]) => value);
    const latestValue = monthlyValues[monthlyValues.length - 1] ?? 0;
    const previousValue = monthlyValues[monthlyValues.length - 2] ?? 0;
    const averageValue = monthlyValues.reduce((sum, value) => sum + value, 0) / monthlyValues.length;
    const trendPercentage = previousValue > 0 ? Number((((latestValue - previousValue) / previousValue) * 100).toFixed(2)) : 0;
    const trendDirection = trendPercentage > 0 ? "up" : trendPercentage < 0 ? "down" : "flat";
    const trendMultiplier = 1 + Math.max(-0.2, Math.min(0.2, trendPercentage / 100)) / 2;
    const weightedPipelineValue = Number(averageValue.toFixed(2));
    const forecastRevenue = Number((Math.max(latestValue, averageValue) * trendMultiplier).toFixed(2));
    const confidenceScore = Math.max(0, Math.min(100, Math.round(35 + Math.min(30, monthlyValues.length * 8) + (latestValue > 0 ? 15 : 0))));

    return {
      forecastRevenue,
      weightedPipelineValue,
      confidenceScore,
      trendPercentage,
      trendDirection,
      winningSignals: [
        { label: "latest-period", value: Number(latestValue.toFixed(2)) },
        { label: "average-period", value: Number(averageValue.toFixed(2)) },
        { label: "recorded-total", value: Number(records.reduce((sum, record) => sum + record.totalValue, 0).toFixed(2)) },
      ],
    };
  }
}
