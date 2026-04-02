import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async getSalesTrend(tenantId: string) {
    // In a real app, this would aggregate data from the 'CrmDeal' or 'SalesLead' tables
    // For Phase 2 UI verification, returning consistent mock data matching the new Trend Indicators.
    return {
      pipelineValue: 1250000,
      wonValue: 850000,
      trendPercentage: 12, // +12%
      trendDirection: "up",
      lastMonthValue: 1100000,
    };
  }

  async getHiringFunnel(tenantId: string) {
    return {
      applicants: 450,
      interviews: 85,
      offers: 12,
      hires: 8,
      conversionRate: 1.8,
      trend: 4.2, // +4.2%
    };
  }

  async getRecommendations(tenantId: string) {
    return [
      {
        id: "rec_1",
        title: "Optimize Ad Spend",
        description: "Your CPC has increased by 15% this week. Reallocate budget to top-performing channels.",
        confidence: 0.85,
        impact: "high",
        category: "growth",
      },
      {
        id: "rec_2",
        title: "Staffing Expansion",
        description: "Sales velocity suggests you'll need 2 more SDRs by next quarter to hit revenue targets.",
        confidence: 0.72,
        impact: "medium",
        category: "hiring",
      },
      {
        id: "rec_3",
        title: "Pricing Adjustment",
        description: "Churn in 'Pro' tier is up. Consider a 10% discount for annual commitments.",
        confidence: 0.64,
        impact: "high",
        category: "retention",
      },
    ];
  }
}
