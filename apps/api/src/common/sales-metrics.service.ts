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
  totalLeads: number;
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
    const totalLeads = leads.length;
    const pipelineValue = leads.reduce((sum, lead) => sum + lead.valueEstimate, 0);
    const wonValue = leads.filter((lead) => lead.status === "won").reduce((sum, lead) => sum + lead.valueEstimate, 0);
    const lastMonthValue = periods.length > 0 ? monthlyTotals.get(periods[periods.length - 1]) ?? 0 : 0;
    const previousMonthValue = periods.length > 1 ? monthlyTotals.get(periods[periods.length - 2]) ?? 0 : 0;
    const trendPercentage = previousMonthValue > 0 ? ((lastMonthValue - previousMonthValue) / previousMonthValue) * 100 : 0;

    return {
      totalLeads,
      pipelineValue,
      wonValue,
      trendPercentage,
      trendDirection: trendPercentage > 0 ? "up" : trendPercentage < 0 ? "down" : "flat",
      lastMonthValue,
    };
  }

  buildRecordTrend(records: SalesRecordMetric[]): SalesTrendSummary {
    const monthlyTotals = new Map<string, number>();

    for (const record of records) {
      const period = record.recordDate.toISOString().slice(0, 7);
      monthlyTotals.set(period, (monthlyTotals.get(period) ?? 0) + record.totalValue);
    }

    const periods = [...monthlyTotals.keys()].sort();
    const totalLeads = records.length;
    const pipelineValue = records.reduce((sum, record) => sum + record.totalValue, 0);
    const lastMonthValue = periods.length > 0 ? monthlyTotals.get(periods[periods.length - 1]) ?? 0 : 0;
    const previousMonthValue = periods.length > 1 ? monthlyTotals.get(periods[periods.length - 2]) ?? 0 : 0;
    const trendPercentage = previousMonthValue > 0 ? ((lastMonthValue - previousMonthValue) / previousMonthValue) * 100 : 0;

    return {
      totalLeads,
      pipelineValue,
      // Use the latest completed period as the closest realized-value proxy for transaction data.
      wonValue: lastMonthValue,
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

  buildRecordAggregateBuckets(records: SalesRecordMetric[]): Array<{ period: string; categoryName: string; totalValue: number; recordCount: number }> {
    const buckets = new Map<string, { totalValue: number; recordCount: number }>();

    for (const record of records) {
      const period = record.recordDate.toISOString().slice(0, 7);
      for (const cat of record.categories) {
        const key = `${period}|${cat.categoryName}`;
        const bucket = buckets.get(key) ?? { totalValue: 0, recordCount: 0 };
        bucket.totalValue += cat.value;
        bucket.recordCount++;
        buckets.set(key, bucket);
      }
    }

    return [...buckets.entries()].map(([key, data]) => {
      const [period, categoryName] = key.split("|");
      return {
        period,
        categoryName,
        totalValue: data.totalValue,
        recordCount: data.recordCount,
      };
    });
  }

  // ── Transactional Sales Record Analytics ────────────────────────────
  // Guided by the Pipeline Analyst agent:
  //   "Segment metrics before drawing conclusions."
  //   "Distinguish leading indicators (pipeline creation) from lagging (revenue)."
  //   "Dashboard architecture that surfaces exceptions and anomalies."

  buildMonthlyBreakdown(records: SalesRecordMetric[]): MonthlyBreakdown[] {
    const monthMap = new Map<string, { totalValue: number; categories: Record<string, number>; recordCount: number }>();

    for (const record of records) {
      const month = record.recordDate.toISOString().slice(0, 7);
      const entry = monthMap.get(month) ?? { totalValue: 0, categories: {}, recordCount: 0 };

      entry.totalValue += record.totalValue;
      entry.recordCount++;

      for (const cat of record.categories) {
        entry.categories[cat.categoryName] = (entry.categories[cat.categoryName] ?? 0) + cat.value;
      }

      monthMap.set(month, entry);
    }

    return [...monthMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, data]) => ({
        month,
        monthLabel: formatMonthLabel(month),
        totalValue: data.totalValue,
        categories: data.categories,
        recordCount: data.recordCount,
      }));
  }

  buildCategoryDistribution(records: SalesRecordMetric[]): CategoryDistribution[] {
    const categoryTotals = new Map<string, { totalValue: number; recordCount: number }>();
    let grandTotal = 0;

    for (const record of records) {
      for (const cat of record.categories) {
        const entry = categoryTotals.get(cat.categoryName) ?? { totalValue: 0, recordCount: 0 };
        entry.totalValue += cat.value;
        entry.recordCount++;
        categoryTotals.set(cat.categoryName, entry);
        grandTotal += cat.value;
      }
    }

    return [...categoryTotals.entries()]
      .map(([name, data]) => ({
        categoryName: name,
        totalValue: data.totalValue,
        percentage: grandTotal > 0 ? (data.totalValue / grandTotal) * 100 : 0,
        recordCount: data.recordCount,
      }))
      .sort((a, b) => b.totalValue - a.totalValue);
  }

  buildInsightsSummary(records: SalesRecordMetric[]): SalesInsightsSummary {
    if (records.length === 0) {
      return {
        totalRevenue: 0, covers: 0, netProfit: 0, profitMargin: 0,
        foodCostPct: 0, laborCostPct: 0, foodCostAmount: 0, laborCostAmount: 0,
        revenueComponents: [], profitComponents: [],
      };
    }

    let totalRevenue = 0;
    let totalCovers = 0;
    let totalFoodCostAmount = 0;
    let totalLaborCostAmount = 0;
    let totalNetProfit = 0;
    let hasNetProfitColumn = false;
    const categoryTotals = new Map<string, number>();

    for (const record of records) {
      totalRevenue += record.totalValue;
      totalCovers += record.covers ?? 0;

      const rawFoodPct = record.foodCostPct ?? 0;
      const rawLaborPct = record.laborCostPct ?? 0;
      // Normalise: values > 1 are treated as whole-number percentages (e.g. 28.5 = 28.5%),
      // values <= 1 are treated as fractional (e.g. 0.285 = 28.5%)
      const foodFraction = rawFoodPct > 1 ? rawFoodPct / 100 : rawFoodPct;
      const laborFraction = rawLaborPct > 1 ? rawLaborPct / 100 : rawLaborPct;
      totalFoodCostAmount += foodFraction * record.totalValue;
      totalLaborCostAmount += laborFraction * record.totalValue;

      if (record.netProfit !== null && record.netProfit !== undefined) {
        totalNetProfit += record.netProfit;
        hasNetProfitColumn = true;
      }

      for (const cat of record.categories) {
        categoryTotals.set(cat.categoryName, (categoryTotals.get(cat.categoryName) ?? 0) + cat.value);
      }
    }

    if (!hasNetProfitColumn) {
      totalNetProfit = totalRevenue - totalFoodCostAmount - totalLaborCostAmount;
    }

    const profitMargin = totalRevenue > 0 ? (totalNetProfit / totalRevenue) * 100 : 0;
    const avgFoodCostPct = totalRevenue > 0 ? (totalFoodCostAmount / totalRevenue) * 100 : 0;
    const avgLaborCostPct = totalRevenue > 0 ? (totalLaborCostAmount / totalRevenue) * 100 : 0;

    const revenueComponents = [...categoryTotals.entries()]
      .filter(([, v]) => v > 0)
      .map(([name, value]) => ({
        name,
        value,
        percentage: totalRevenue > 0 ? (value / totalRevenue) * 100 : 0,
      }))
      .sort((a, b) => b.value - a.value);

    const profitComponents: SalesInsightsSummary["profitComponents"] = [];
    if (totalFoodCostAmount > 0) {
      profitComponents.push({
        name: "Food Cost",
        value: totalFoodCostAmount,
        percentage: totalRevenue > 0 ? (totalFoodCostAmount / totalRevenue) * 100 : 0,
        type: "cost",
      });
    }
    if (totalLaborCostAmount > 0) {
      profitComponents.push({
        name: "Labor Cost",
        value: totalLaborCostAmount,
        percentage: totalRevenue > 0 ? (totalLaborCostAmount / totalRevenue) * 100 : 0,
        type: "cost",
      });
    }
    if (totalNetProfit > 0) {
      profitComponents.push({
        name: "Net Profit",
        value: totalNetProfit,
        percentage: totalRevenue > 0 ? (totalNetProfit / totalRevenue) * 100 : 0,
        type: "profit",
      });
    }

    return {
      totalRevenue,
      covers: totalCovers,
      netProfit: totalNetProfit,
      profitMargin,
      foodCostPct: avgFoodCostPct,
      laborCostPct: avgLaborCostPct,
      foodCostAmount: totalFoodCostAmount,
      laborCostAmount: totalLaborCostAmount,
      revenueComponents,
      profitComponents,
    };
  }

  buildCategoryTrends(records: SalesRecordMetric[]): CategoryTrend[] {
    const categoryMonths = new Map<string, Map<string, number>>();

    for (const record of records) {
      const month = record.recordDate.toISOString().slice(0, 7);

      for (const cat of record.categories) {
        let monthMap = categoryMonths.get(cat.categoryName);
        if (!monthMap) {
          monthMap = new Map();
          categoryMonths.set(cat.categoryName, monthMap);
        }
        monthMap.set(month, (monthMap.get(month) ?? 0) + cat.value);
      }
    }

    return [...categoryMonths.entries()].map(([categoryName, monthMap]) => {
      const months = [...monthMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, value]) => ({ month, value }));

      const { trend, trendPercentage } = computeTrend(months);

      return { categoryName, months, trend, trendPercentage };
    });
  }

  buildDailyBreakdown(records: SalesRecordMetric[]): DailyBreakdown[] {
    const buckets = new Map<string, { totalValue: number; unitsSold: number; categories: Record<string, number> }>();

    for (const record of records) {
      const date = record.recordDate.toISOString().slice(0, 10);
      const entry = buckets.get(date) ?? { totalValue: 0, unitsSold: 0, categories: {} };

      entry.totalValue += record.totalValue;
      entry.unitsSold += record.covers ?? 0;

      for (const cat of record.categories) {
        entry.categories[cat.categoryName] = (entry.categories[cat.categoryName] ?? 0) + cat.value;
      }

      buckets.set(date, entry);
    }

    return [...buckets.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, data]) => ({
        date,
        totalValue: data.totalValue,
        unitsSold: data.unitsSold,
        categories: data.categories,
      }));
  }
}

// ── Supporting types for transactional analytics ──────────────────────

type SalesRecordMetric = {
  recordDate: Date;
  totalValue: number;
  covers?: number | null;
  foodCostPct?: number | null;
  laborCostPct?: number | null;
  netProfit?: number | null;
  product?: string | null;
  channel?: string | null;
  categories: Array<{ categoryName: string; value: number }>;
};

export type SalesInsightsSummary = {
  totalRevenue: number;
  covers: number;
  netProfit: number;
  profitMargin: number;
  foodCostPct: number;
  laborCostPct: number;
  foodCostAmount: number;
  laborCostAmount: number;
  revenueComponents: Array<{ name: string; value: number; percentage: number }>;
  profitComponents: Array<{ name: string; value: number; percentage: number; type: "cost" | "profit" }>;
};

type MonthlyBreakdown = {
  month: string;
  monthLabel: string;
  totalValue: number;
  categories: Record<string, number>;
  recordCount: number;
};

type CategoryDistribution = {
  categoryName: string;
  totalValue: number;
  percentage: number;
  recordCount: number;
};

type CategoryTrend = {
  categoryName: string;
  months: Array<{ month: string; value: number }>;
  trend: "up" | "down" | "flat";
  trendPercentage: number;
};

export type DailyBreakdown = {
  date: string;
  totalValue: number;
  unitsSold: number;
  categories: Record<string, number>;
};

// ── Helpers ──────────────────────────────────────────────────────────

function formatMonthLabel(month: string): string {
  const [year, m] = month.split("-");
  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  const monthIndex = parseInt(m, 10) - 1;
  return `${monthNames[monthIndex] ?? m} ${year}`;
}

function computeTrend(months: Array<{ month: string; value: number }>): { trend: "up" | "down" | "flat"; trendPercentage: number } {
  if (months.length < 2) return { trend: "flat", trendPercentage: 0 };

  const last = months[months.length - 1].value;
  const prev = months[months.length - 2].value;
  const trendPercentage = prev > 0 ? ((last - prev) / prev) * 100 : 0;

  return {
    trend: trendPercentage > 1 ? "up" : trendPercentage < -1 ? "down" : "flat",
    trendPercentage: Number(trendPercentage.toFixed(1)),
  };
}
