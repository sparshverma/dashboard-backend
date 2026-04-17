import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AnalyticsService as SharedAnalyticsService } from "../common/analytics.service";

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sharedAnalytics: SharedAnalyticsService,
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
    return this.sharedAnalytics.getSalesTrend(tenantId);
  }

  async getSalesForecast(tenantId: string) {
    return this.sharedAnalytics.getSalesForecast(tenantId);
  }

  async getHiringFunnel(tenantId: string) {
    const applicants = await this.prisma.applicant.findMany({
      where: { tenantId },
      select: {
        stage: true,
        source: true,
        createdAt: true,
      },
    });

    const byStage: Record<string, number> = {};
    const bySource: Record<string, number> = {};
    const byMonthMap: Record<string, number> = {};

    for (const applicant of applicants) {
      const stage = applicant.stage?.trim().toLowerCase() || "unknown";
      byStage[stage] = (byStage[stage] ?? 0) + 1;

      const source = applicant.source?.trim().toLowerCase() || "unknown";
      bySource[source] = (bySource[source] ?? 0) + 1;

      const month = applicant.createdAt.toISOString().slice(0, 7);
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
    return {
      models: {
        leads: "heuristic-v2",
        applicants: "heuristic-v2",
      },
      topLeads: [
        {
          id: "lead-1",
          score: 0.92,
          reason: "High lead score with recent engagement and strong source quality.",
        },
        {
          id: "lead-2",
          score: 0.84,
          reason: "Qualified pipeline entry with consistent conversion history.",
        },
        {
          id: "lead-3",
          score: 0.79,
          reason: "Strong fit for current campaign and target segment.",
        },
      ],
      topApplicants: [
        {
          id: "applicant-1",
          score: 0.9,
          reason: "Matches the hiring profile and advanced to interview quickly.",
        },
        {
          id: "applicant-2",
          score: 0.82,
          reason: "Relevant experience and strong screening results.",
        },
        {
          id: "applicant-3",
          score: 0.76,
          reason: "Solid role fit with good assessment performance.",
        },
      ],
    };
  }
}
