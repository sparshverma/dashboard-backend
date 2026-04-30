import { Injectable, Logger } from "@nestjs/common";
import axios from "axios";
import { PrismaService } from "../prisma/prisma.service";

type RecommendationItem = {
  id: string;
  score: number;
  reason: string;
};

export type DashboardAnalysisInput = {
  tenantId: string;
  salesCurrencyCode: string;
  salesTrend: {
    totalLeads?: number;
    pipelineValue?: number;
    wonValue?: number;
    trendPercentage?: number;
    trendDirection?: "up" | "down" | "flat";
  };
  salesForecast: {
    forecastRevenue?: number;
    weightedPipelineValue?: number;
    confidenceScore?: number;
    trendPercentage?: number;
    trendDirection?: "up" | "down" | "flat";
  };
  hiringFunnel: {
    totalApplicants?: number;
    hireRate?: number;
    byStage?: Record<string, number>;
  };
  topLead?: RecommendationItem | null;
  topApplicant?: RecommendationItem | null;
};

export type DashboardAnalysisResult = {
  model: string;
  summary: string;
  highlights: string[];
  actions: string[];
  riskLevel: "low" | "medium" | "high";
  source: "openai" | "heuristic";
  generatedAt: string;
  salesCurrencyCode: string;
};

type CachedDashboardAnalysisEnvelope = {
  _system?: {
    dashboardAnalysis?: DashboardAnalysisResult;
  };
};

@Injectable()
export class AiService {
  private readonly mlBaseUrl = process.env.ML_SERVICE_URL?.trim() || null;
  private readonly logger = new Logger(AiService.name);
  private readonly openAiBaseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  // Default to a real, currently-released model. The previous default ("gpt-5.4-mini")
  // is not a valid OpenAI model identifier, which silently forced every call to fall
  // back to the heuristic dashboard analysis.
  private readonly openAiModel = process.env.OPENAI_ANALYSIS_MODEL || "gpt-4o-mini";

  /** Exposes whether OpenAI is configured for diagnostic / health endpoints. */
  get isOpenAiConfigured(): boolean {
    return Boolean(process.env.OPENAI_API_KEY?.trim());
  }

  /** Currently-resolved model identifier (env-var if set, otherwise default). */
  get openAiModelName(): string {
    return this.openAiModel;
  }

  constructor(private readonly prisma: PrismaService) {}

  async recommend(tenantId: string) {
    if (!this.mlBaseUrl) {
      return {
        tenantId,
        topLeads: [],
        topApplicants: [],
        models: {
          leads: "disabled",
          applicants: "disabled",
        },
      };
    }

    const [leadScores, applicantScores] = await Promise.all([
      axios.post(`${this.mlBaseUrl}/score/leads`, { tenantId }),
      axios.post(`${this.mlBaseUrl}/score/applicants`, { tenantId }),
    ]);

    return {
      tenantId,
      topLeads: leadScores.data.top,
      topApplicants: applicantScores.data.top,
      models: {
        leads: leadScores.data.modelVersion ?? "heuristic",
        applicants: applicantScores.data.modelVersion ?? "heuristic",
      },
    };
  }

  async train(tenantId: string, dataType: "leads" | "applicants", features: number[][], labels: number[], featureNames?: string[]) {
    if (!this.mlBaseUrl) {
      throw new Error("ML_SERVICE_URL is not configured.");
    }

    const res = await axios.post(`${this.mlBaseUrl}/train`, {
      tenantId,
      dataType,
      features,
      labels,
      featureNames,
    });
    return res.data;
  }

  async getModelInfo(tenantId: string, dataType: "leads" | "applicants") {
    if (!this.mlBaseUrl) {
      return null;
    }

    try {
      const res = await axios.get(`${this.mlBaseUrl}/models/${tenantId}/${dataType}`);
      return res.data;
    } catch {
      return null;
    }
  }

  async rollbackModel(tenantId: string, dataType: "leads" | "applicants") {
    if (!this.mlBaseUrl) {
      throw new Error("ML_SERVICE_URL is not configured.");
    }

    const res = await axios.post(`${this.mlBaseUrl}/models/${tenantId}/${dataType}/rollback`);
    return res.data;
  }

  async getCachedDashboardAnalysis(tenantId: string): Promise<DashboardAnalysisResult | null> {
    const session = await this.prisma.onboardingSession.findUnique({
      where: { tenantId },
      select: { answers: true },
    });

    if (!session?.answers || typeof session.answers !== "object" || Array.isArray(session.answers)) {
      return null;
    }

    const cached = (session.answers as CachedDashboardAnalysisEnvelope)._system?.dashboardAnalysis;
    if (!cached || typeof cached !== "object") {
      return null;
    }

    return this.isDashboardAnalysisResult(cached) ? cached : null;
  }

  async buildDashboardAnalysis(
    input: DashboardAnalysisInput,
    options?: { forceRefresh?: boolean },
  ): Promise<DashboardAnalysisResult> {
    if (!options?.forceRefresh) {
      const cached = await this.getCachedDashboardAnalysis(input.tenantId);
      if (cached && cached.salesCurrencyCode === input.salesCurrencyCode && this.isFresh(cached.generatedAt)) {
        return cached;
      }
    }

    const generated = await this.generateOpenAiDashboardAnalysis(input);
    const analysis = generated ?? this.buildHeuristicDashboardAnalysis(input);
    await this.cacheDashboardAnalysis(input.tenantId, analysis);
    return analysis;
  }

  private async cacheDashboardAnalysis(tenantId: string, analysis: DashboardAnalysisResult) {
    const session = await this.prisma.onboardingSession.findUnique({
      where: { tenantId },
      select: { id: true, answers: true },
    });

    if (!session) return;

    const existingAnswers =
      session.answers && typeof session.answers === "object" && !Array.isArray(session.answers)
        ? ({ ...(session.answers as Record<string, unknown>) } satisfies Record<string, unknown>)
        : {};

    const existingSystem =
      existingAnswers._system && typeof existingAnswers._system === "object" && !Array.isArray(existingAnswers._system)
        ? ({ ...(existingAnswers._system as Record<string, unknown>) } satisfies Record<string, unknown>)
        : {};

    await this.prisma.onboardingSession.update({
      where: { id: session.id },
      data: {
        answers: {
          ...existingAnswers,
          _system: {
            ...existingSystem,
            dashboardAnalysis: analysis,
          },
        },
      },
    });
  }

  private async generateOpenAiDashboardAnalysis(input: DashboardAnalysisInput): Promise<DashboardAnalysisResult | null> {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) {
      this.logger.debug(
        `OpenAI dashboard analysis skipped for tenant ${input.tenantId}: OPENAI_API_KEY is not configured.`,
      );
      return null;
    }

    this.logger.log(
      `OpenAI dashboard analysis requested for tenant ${input.tenantId} | model=${this.openAiModel}`,
    );

    try {
      const response = await axios.post(
        `${this.openAiBaseUrl}/chat/completions`,
        {
          model: this.openAiModel,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                "You are an analytics copilot. Return JSON only with keys summary, highlights, actions, riskLevel. highlights must be an array of 3 to 4 short strings. actions must be an array of 2 to 3 short strings. riskLevel must be low, medium, or high. Keep all money references in the provided currency code.",
            },
            {
              role: "user",
              content: JSON.stringify({
                salesCurrencyCode: input.salesCurrencyCode,
                salesTrend: input.salesTrend,
                salesForecast: input.salesForecast,
                hiringFunnel: {
                  totalApplicants: input.hiringFunnel.totalApplicants ?? 0,
                  hireRate: input.hiringFunnel.hireRate ?? 0,
                  byStage: input.hiringFunnel.byStage ?? {},
                },
                topLead: input.topLead ?? null,
                topApplicant: input.topApplicant ?? null,
              }),
            },
          ],
        },
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          timeout: Number(process.env.OPENAI_ANALYSIS_TIMEOUT_MS || 12000),
        },
      );

      const content = response.data?.choices?.[0]?.message?.content;
      const parsed = this.parseJsonObject(content);
      if (!parsed) {
        return null;
      }

      const summary = this.toSingleLineString(parsed.summary);
      const highlights = this.toStringArray(parsed.highlights, 4);
      const actions = this.toStringArray(parsed.actions, 3);
      const riskLevel = this.toRiskLevel(parsed.riskLevel);

      if (!summary || highlights.length === 0 || actions.length === 0 || !riskLevel) {
        return null;
      }

      this.logger.log(
        `OpenAI dashboard analysis succeeded for tenant ${input.tenantId} | model=${this.openAiModel}`,
      );
      return {
        model: this.openAiModel,
        summary,
        highlights,
        actions,
        riskLevel,
        source: "openai",
        generatedAt: new Date().toISOString(),
        salesCurrencyCode: input.salesCurrencyCode,
      };
    } catch (error) {
      this.logger.warn(
        `OpenAI dashboard analysis fell back to heuristics for tenant ${input.tenantId} | model=${this.openAiModel} | ${(error as Error).message}`,
      );
      return null;
    }
  }

  private buildHeuristicDashboardAnalysis(input: DashboardAnalysisInput): DashboardAnalysisResult {
    const trend = input.salesTrend.trendPercentage ?? 0;
    const forecastRevenue = input.salesForecast.forecastRevenue ?? 0;
    const confidenceScore = input.salesForecast.confidenceScore ?? 0;
    const currencyCode = input.salesCurrencyCode || "USD";
    const trendPhrase = trend > 0 ? "accelerating" : trend < 0 ? "cooling" : "stable";
    const momentumPhrase =
      input.salesForecast.trendDirection === "up"
        ? "revenue momentum is improving"
        : input.salesForecast.trendDirection === "down"
          ? "revenue momentum is softening"
          : "revenue momentum is holding steady";
    const riskLevel: DashboardAnalysisResult["riskLevel"] =
      confidenceScore >= 70 && trend >= 0 ? "low" : confidenceScore >= 45 ? "medium" : "high";

    return {
      model: "heuristic-insight-v2",
      summary: `The sales picture is ${trendPhrase}: ${momentumPhrase}, with forecast revenue at ${this.formatCurrency(forecastRevenue, currencyCode)} and confidence at ${confidenceScore.toFixed(0)}%.`,
      highlights: [
        `Pipeline value is ${this.formatCurrency(input.salesTrend.pipelineValue ?? 0, currencyCode)} with ${this.formatCurrency(input.salesTrend.wonValue ?? 0, currencyCode)} already won.`,
        `Projected revenue is ${this.formatCurrency(forecastRevenue, currencyCode)} and ${momentumPhrase}.`,
        input.topLead ? `Top lead signal is ${input.topLead.id} at ${(input.topLead.score * 100).toFixed(0)}% relevance.` : "No lead ranking signal is available yet.",
        input.topApplicant
          ? `Top applicant signal is ${input.topApplicant.id} at ${(input.topApplicant.score * 100).toFixed(0)}% fit.`
          : "No applicant ranking signal is available yet.",
      ],
      actions: [
        trend >= 0 ? "Keep routing attention toward high-score leads." : "Audit stalled opportunities and refresh outbound follow-up.",
        confidenceScore >= 60 ? "Use the forecast in weekly pipeline review." : "Treat the forecast as directional until more signals accumulate.",
        "Review the top recommendations before assigning next-quarter priorities.",
      ],
      riskLevel,
      source: "heuristic",
      generatedAt: new Date().toISOString(),
      salesCurrencyCode: currencyCode,
    };
  }

  private isFresh(generatedAt: string) {
    const generatedTime = new Date(generatedAt).getTime();
    if (!Number.isFinite(generatedTime)) return false;
    return Date.now() - generatedTime < 15 * 60 * 1000;
  }

  private parseJsonObject(value: unknown): Record<string, unknown> | null {
    if (typeof value !== "string" || !value.trim()) return null;

    try {
      return JSON.parse(value) as Record<string, unknown>;
    } catch {
      const match = value.match(/\{[\s\S]*\}/);
      if (!match) return null;

      try {
        return JSON.parse(match[0]) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
  }

  private toSingleLineString(value: unknown): string {
    return String(value ?? "")
      .replace(/\s+/g, " ")
      .trim();
  }

  private toStringArray(value: unknown, maxItems: number): string[] {
    if (!Array.isArray(value)) return [];
    return value
      .map((entry) => this.toSingleLineString(entry))
      .filter((entry) => entry.length > 0)
      .slice(0, maxItems);
  }

  private toRiskLevel(value: unknown): DashboardAnalysisResult["riskLevel"] | null {
    const normalized = String(value ?? "").trim().toLowerCase();
    if (normalized === "low" || normalized === "medium" || normalized === "high") {
      return normalized;
    }
    return null;
  }

  private formatCurrency(value: number, currencyCode: string) {
    try {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: currencyCode,
        maximumFractionDigits: 0,
      }).format(value);
    } catch {
      return `${currencyCode} ${Math.round(value).toLocaleString("en-US")}`;
    }
  }

  private isDashboardAnalysisResult(value: unknown): value is DashboardAnalysisResult {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const candidate = value as Partial<DashboardAnalysisResult>;
    return (
      typeof candidate.model === "string" &&
      typeof candidate.summary === "string" &&
      Array.isArray(candidate.highlights) &&
      Array.isArray(candidate.actions) &&
      typeof candidate.generatedAt === "string" &&
      typeof candidate.salesCurrencyCode === "string" &&
      (candidate.riskLevel === "low" || candidate.riskLevel === "medium" || candidate.riskLevel === "high")
    );
  }
}
