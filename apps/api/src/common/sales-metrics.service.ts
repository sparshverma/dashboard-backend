import { Injectable } from "@nestjs/common";

type SalesLeadMetric = {
  valueEstimate: number;
  status: string;
  source: string;
  createdAt: Date;
};

type SalesSummary = {
  totalLeads: number;
  pipelineValue: number;
  wonValue: number;
};

type SalesBreakdownSummary = SalesSummary & {
  conversionRate: number;
  byStatus: Record<string, { count: number; value: number }>;
  bySource: Record<string, { count: number; value: number }>;
  byMonth: Array<{ month: string; count: number; value: number }>;
};

type SalesTrendSummary = {
  pipelineValue: number;
  wonValue: number;
  trendPercentage: number;
  trendDirection: "up" | "down" | "flat";
  lastMonthValue: number;
};

type SalesAggregateBucket = {
  period: string;
  status: string;
  source: string;
  leadCount: number;
  totalValue: number;
  avgValue: number;
};

@Injectable()
export class SalesMetricsService {
  buildSummary(leads: SalesLeadMetric[]): SalesSummary {
    const totalLeads = leads.length;
    const pipelineValue = leads.reduce((sum, lead) => sum + lead.valueEstimate, 0);
    const wonValue = leads.filter((lead) => lead.status === "won").reduce((sum, lead) => sum + lead.valueEstimate, 0);

    return { totalLeads, pipelineValue, wonValue };
  }

  buildBreakdown(leads: SalesLeadMetric[]): SalesBreakdownSummary {
    const summary = this.buildSummary(leads);

    const byStatus: Record<string, { count: number; value: number }> = {};
    const bySource: Record<string, { count: number; value: number }> = {};
    const byMonth: Record<string, { count: number; value: number }> = {};

    for (const lead of leads) {
      if (!byStatus[lead.status]) byStatus[lead.status] = { count: 0, value: 0 };
      byStatus[lead.status].count++;
      byStatus[lead.status].value += lead.valueEstimate;

      if (!bySource[lead.source]) bySource[lead.source] = { count: 0, value: 0 };
      bySource[lead.source].count++;
      bySource[lead.source].value += lead.valueEstimate;

      const month = lead.createdAt.toISOString().slice(0, 7);
      if (!byMonth[month]) byMonth[month] = { count: 0, value: 0 };
      byMonth[month].count++;
      byMonth[month].value += lead.valueEstimate;
    }

    return {
      ...summary,
      conversionRate: summary.totalLeads > 0 ? leads.filter((lead) => lead.status === "won").length / summary.totalLeads : 0,
      byStatus,
      bySource,
      byMonth: Object.entries(byMonth)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, data]) => ({ month, ...data })),
    };
  }

  buildTrend(leads: SalesLeadMetric[]): SalesTrendSummary {
    const monthlyTotals = new Map<string, number>();

    for (const lead of leads) {
      const period = lead.createdAt.toISOString().slice(0, 7);
      monthlyTotals.set(period, (monthlyTotals.get(period) ?? 0) + lead.valueEstimate);
    }

    const periods = [...monthlyTotals.keys()].sort();
    const pipelineValue = leads.reduce((sum, lead) => sum + lead.valueEstimate, 0);
    const wonValue = leads.filter((lead) => lead.status === "won").reduce((sum, lead) => sum + lead.valueEstimate, 0);
    const lastMonthValue = periods.length > 0 ? monthlyTotals.get(periods[periods.length - 1]) ?? 0 : 0;
    const previousMonthValue = periods.length > 1 ? monthlyTotals.get(periods[periods.length - 2]) ?? 0 : 0;
    const trendPercentage = previousMonthValue > 0 ? ((lastMonthValue - previousMonthValue) / previousMonthValue) * 100 : 0;

    return {
      pipelineValue,
      wonValue,
      trendPercentage,
      trendDirection: trendPercentage > 0 ? "up" : trendPercentage < 0 ? "down" : "flat",
      lastMonthValue,
    };
  }

  buildAggregateBuckets(leads: SalesLeadMetric[]): SalesAggregateBucket[] {
    const buckets = new Map<string, { count: number; totalValue: number }>();

    for (const lead of leads) {
      const period = lead.createdAt.toISOString().slice(0, 7);
      const key = `${period}|${lead.status}|${lead.source}`;
      const bucket = buckets.get(key) ?? { count: 0, totalValue: 0 };
      bucket.count++;
      bucket.totalValue += lead.valueEstimate;
      buckets.set(key, bucket);
    }

    return [...buckets.entries()].map(([key, data]) => {
      const [period, status, source] = key.split("|");
      return {
        period,
        status,
        source,
        leadCount: data.count,
        totalValue: data.totalValue,
        avgValue: data.count > 0 ? data.totalValue / data.count : 0,
      };
    });
  }
}