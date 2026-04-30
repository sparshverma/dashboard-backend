import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AnalyticsService as SharedAnalyticsService } from "../common/analytics.service";
import { AiService } from "../ai/ai.service";

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sharedAnalytics: SharedAnalyticsService,
    private readonly ai: AiService,
  ) {}

  private calculateTrend(byMonth: Array<{ month: string; count: number }>) {
    if (byMonth.length < 2) {
      return 0;
    }

    const previous = byMonth[byMonth.length - 2]?.count ?? 0;
    const current = byMonth[byMonth.length - 1]?.count ?? 0;

    if (previous === 0) {
      return current > 0 ? 100 : 0;
    }

    return Number((((current - previous) / previous) * 100).toFixed(2));
  }

  async getSalesTrend(tenantId: string) {
    const [trend, currencyCode] = await Promise.all([
      this.sharedAnalytics.getSalesTrend(tenantId),
      this.sharedAnalytics.getSalesCurrency(tenantId),
    ]);

    return {
      ...trend,
      currencyCode: currencyCode ?? "USD",
    };
  }

  async getSalesForecast(tenantId: string) {
    const [forecast, currencyCode] = await Promise.all([
      this.sharedAnalytics.getSalesForecast(tenantId),
      this.sharedAnalytics.getSalesCurrency(tenantId),
    ]);

    return {
      ...forecast,
      currencyCode: currencyCode ?? "USD",
    };
  }

  async getHiringFunnel(tenantId: string) {
    let applicants: Array<{ stage: string; source: string; appliedAt: Date | null; createdAt: Date }>;
    try {
      applicants = await this.prisma.applicant.findMany({
        where: { tenantId },
        select: { stage: true, source: true, appliedAt: true, createdAt: true },
      });
    } catch {
      // appliedAt column may not exist yet if the migration is pending — fall back without it
      const rows = await this.prisma.applicant.findMany({
        where: { tenantId },
        select: { stage: true, source: true, createdAt: true },
      });
      applicants = rows.map((r) => ({ ...r, appliedAt: null }));
    }

    const byStage: Record<string, number> = {};
    const bySource: Record<string, number> = {};
    const byMonthMap: Record<string, number> = {};

    for (const applicant of applicants) {
      const stage = applicant.stage?.trim().toLowerCase() || "unknown";
      byStage[stage] = (byStage[stage] ?? 0) + 1;

      const source = applicant.source?.trim().toLowerCase() || "unknown";
      bySource[source] = (bySource[source] ?? 0) + 1;

      const effectiveDate = applicant.appliedAt ?? applicant.createdAt;
      const month = effectiveDate.toISOString().slice(0, 7);
      byMonthMap[month] = (byMonthMap[month] ?? 0) + 1;
    }

    const byMonth = Object.entries(byMonthMap)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([month, count]) => ({ month, count }));

    const totalApplicants = applicants.length;
    const interviews = byStage.interview ?? 0;
    const offers = byStage.offer ?? 0;
    const hires = byStage.hired ?? 0;
    const hireRate = totalApplicants > 0 ? hires / totalApplicants : 0;
    const conversionRate = Number((hireRate * 100).toFixed(2));

    return {
      totalApplicants,
      hireRate,
      stageCounts: byStage,
      byStage,
      bySource,
      byMonth,
      interviews,
      offers,
      hires,
      conversionRate,
      trend: this.calculateTrend(byMonth),
    };
  }

  async getRecommendations(tenantId: string) {
    const [salesTrend, salesForecast, hiringFunnel, currencyCode, topLeads, topApplicants] = await Promise.all([
      this.getSalesTrend(tenantId),
      this.getSalesForecast(tenantId),
      this.getHiringFunnel(tenantId),
      this.sharedAnalytics.getSalesCurrency(tenantId),
      this.getTopLeadRecommendations(tenantId),
      this.getTopApplicantRecommendations(tenantId),
    ]);

    type DashboardAnalysis = Awaited<ReturnType<typeof this.ai.buildDashboardAnalysis>>;
    let analysis: DashboardAnalysis;
    try {
      analysis = await this.ai.buildDashboardAnalysis(
        {
          tenantId,
          salesCurrencyCode: currencyCode ?? "USD",
          salesTrend,
          salesForecast,
          hiringFunnel,
          topLead: topLeads[0] ?? null,
          topApplicant: topApplicants[0] ?? null,
        },
        { forceRefresh: false },
      );
    } catch {
      analysis = {
        model: "fallback",
        summary: "AI analysis temporarily unavailable.",
        highlights: [],
        actions: [],
        riskLevel: "medium" as const,
        source: "heuristic" as const,
        generatedAt: new Date().toISOString(),
        salesCurrencyCode: currencyCode ?? "USD",
      } as DashboardAnalysis;
    }

    return {
      models: {
        leads: "tenant-ranking-v1",
        applicants: "tenant-ranking-v1",
        narrative: analysis.model,
      },
      salesCurrencyCode: currencyCode ?? "USD",
      analysis,
      topLeads,
      topApplicants,
    };
  }

  async refreshDashboardAnalysis(tenantId: string) {
    const [salesTrend, salesForecast, hiringFunnel, currencyCode, topLeads, topApplicants] = await Promise.all([
      this.getSalesTrend(tenantId),
      this.getSalesForecast(tenantId),
      this.getHiringFunnel(tenantId),
      this.sharedAnalytics.getSalesCurrency(tenantId),
      this.getTopLeadRecommendations(tenantId),
      this.getTopApplicantRecommendations(tenantId),
    ]);

    return this.ai.buildDashboardAnalysis(
      {
        tenantId,
        salesCurrencyCode: currencyCode ?? "USD",
        salesTrend,
        salesForecast,
        hiringFunnel,
        topLead: topLeads[0] ?? null,
        topApplicant: topApplicants[0] ?? null,
      },
      { forceRefresh: true },
    );
  }

  private async getTopLeadRecommendations(tenantId: string) {
    const leads = await this.prisma.salesLead.findMany({
      where: { tenantId },
      orderBy: [{ score: "desc" }, { valueEstimate: "desc" }, { updatedAt: "desc" }],
      take: 3,
      select: {
        externalId: true,
        companyName: true,
        valueEstimate: true,
        score: true,
        status: true,
        source: true,
      },
    });

    return leads.map((lead, index) => ({
      id: lead.externalId,
      score: this.normalizeRecommendationScore(lead.score, index === 0 ? 0.88 : index === 1 ? 0.78 : 0.68),
      reason: `${lead.companyName} is ${lead.status} via ${lead.source} with ${Math.round(lead.valueEstimate).toLocaleString("en-US")} in estimated value.`,
    }));
  }

  private async getTopApplicantRecommendations(tenantId: string) {
    const applicants = await this.prisma.applicant.findMany({
      where: { tenantId },
      orderBy: [{ score: "desc" }, { updatedAt: "desc" }],
      take: 3,
      select: {
        externalId: true,
        fullName: true,
        stage: true,
        source: true,
        score: true,
      },
    });

    return applicants.map((applicant, index) => ({
      id: applicant.externalId,
      score: this.normalizeRecommendationScore(applicant.score, index === 0 ? 0.84 : index === 1 ? 0.76 : 0.68),
      reason: `${applicant.fullName} is currently in ${applicant.stage} from ${applicant.source}.`,
    }));
  }

  private normalizeRecommendationScore(score: number | null, fallback: number) {
    if (typeof score === "number" && Number.isFinite(score)) {
      return Math.max(0, Math.min(1, score));
    }

    return fallback;
  }
}
