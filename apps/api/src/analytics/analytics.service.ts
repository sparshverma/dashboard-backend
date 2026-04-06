import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async getSalesTrend(tenantId: string) {
    // In a real app, this would aggregate data from the 'CrmDeal' or 'SalesLead' tables.
    // The Overview page expects total counts plus value trend data, so return that shape directly.
    return {
      totalLeads: 24,
      pipelineValue: 1250000,
      wonValue: 850000,
      conversionRate: 68,
      trendPercentage: 12, // +12%
      trendDirection: "up",
      lastMonthValue: 1100000,
      byStatus: {
        new: { count: 8, value: 220000 },
        contacted: { count: 6, value: 310000 },
        qualified: { count: 5, value: 420000 },
        won: { count: 3, value: 850000 },
        lost: { count: 2, value: 80000 },
      },
      bySource: {
        referrals: { count: 9, value: 410000 },
        web: { count: 8, value: 390000 },
        outbound: { count: 5, value: 260000 },
        events: { count: 2, value: 190000 },
      },
      byMonth: [
        { month: "Jan", count: 5, value: 180000 },
        { month: "Feb", count: 6, value: 240000 },
        { month: "Mar", count: 7, value: 320000 },
        { month: "Apr", count: 6, value: 510000 },
      ],
    };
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
      trend: 4.2, // +4.2%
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
