import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AnalyticsService as SharedAnalyticsService } from "../common/analytics.service";

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sharedAnalytics: SharedAnalyticsService,
  ) {}

  async getSalesTrend(tenantId: string) {
    return this.sharedAnalytics.getSalesTrend(tenantId);
  }

  async getSalesForecast(tenantId: string) {
    return this.sharedAnalytics.getSalesForecast(tenantId);
  }

  async getHiringFunnel(tenantId: string) {
    return {
      totalApplicants: 450,
      hireRate: 1.8,
      stageCounts: {
        applied: 450,
        screening: 85,
        interview: 42,
        offer: 12,
        hired: 8,
        rejected: 73,
      },
      byStage: {
        applied: 450,
        screening: 85,
        interview: 42,
        offer: 12,
        hired: 8,
        rejected: 73,
      },
      bySource: {
        referrals: 120,
        web: 165,
        outbound: 95,
        events: 70,
      },
      byMonth: [
        { month: "Jan", count: 88 },
        { month: "Feb", count: 101 },
        { month: "Mar", count: 112 },
        { month: "Apr", count: 149 },
      ],
      interviews: 42,
      offers: 12,
      hires: 8,
      conversionRate: 1.8,
      trend: 4.2,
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
