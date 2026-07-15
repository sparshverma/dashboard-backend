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
  source: "openrouter" | "heuristic";
  generatedAt: string;
  salesCurrencyCode: string;
};

type CachedDashboardAnalysisEnvelope = {
  _system?: {
    dashboardAnalysis?: DashboardAnalysisResult;
    salesInsight?: SalesInsightResult;
  };
};

export type SalesInsightInput = {
  tenantId: string;
  currencyCode: string;
  periodLabel: string;
  totalRevenue: number;
  covers: number;
  netProfit: number;
  profitMargin: number;
  foodCostPct: number;
  laborCostPct: number;
  revenueComponents: Array<{ name: string; value: number; percentage: number }>;
};

export type SalesInsightResult = {
  model: string;
  summary: string;
  insights: string[];
  recommendation: string;
  riskLevel: "low" | "medium" | "high";
  source: "openrouter" | "heuristic";
  generatedAt: string;
  currencyCode: string;
};

@Injectable()
export class AiService {
  private readonly mlBaseUrl = process.env.ML_SERVICE_URL?.trim() || null;
  private readonly logger = new Logger(AiService.name);
  private readonly openRouterBaseUrl = (process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/+$/, "");
  private readonly openRouterModel = process.env.OPENROUTER_MODEL || "google/gemma-4-31b-it";

  /** Exposes whether OpenRouter is configured for diagnostic / health endpoints. */
  get isOpenRouterConfigured(): boolean {
    return Boolean(process.env.OPENROUTER_API_KEY?.trim());
  }

  /** Currently-resolved model identifier (env-var if set, otherwise default). */
  get openRouterModelName(): string {
    return this.openRouterModel;
  }

  private getMlHeaders() {
    const key = process.env.ML_SERVICE_API_KEY?.trim();
    return key ? { "X-API-Key": key } : {};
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

    const leads = await this.prisma.salesLead.findMany({ where: { tenantId } });
    const scorableLeads = leads.map((l) => ({
      id: l.id,
      features: [l.valueEstimate, this.encodeLeadSource(l.source), this.encodeLeadStatus(l.status)],
    }));

    const applicants = await this.prisma.applicant.findMany({ where: { tenantId } });
    const scorableApplicants = applicants.map((a) => ({
      id: a.id,
      features: [this.encodeApplicantStage(a.stage), this.encodeApplicantSource(a.source)],
    }));

    const [leadScores, applicantScores] = await Promise.all([
      axios.post(`${this.mlBaseUrl}/score/leads`, { tenantId, items: scorableLeads }, { headers: this.getMlHeaders() }),
      axios.post(`${this.mlBaseUrl}/score/applicants`, { tenantId, items: scorableApplicants }, { headers: this.getMlHeaders() }),
    ]);

    // Save prediction scores back to database
    if (leadScores.data.top && leadScores.data.top.length > 0) {
      for (const item of leadScores.data.top) {
        await this.prisma.salesLead.update({
          where: { id: item.id },
          data: { score: item.score },
        });
      }
    }

    if (applicantScores.data.top && applicantScores.data.top.length > 0) {
      for (const item of applicantScores.data.top) {
        await this.prisma.applicant.update({
          where: { id: item.id },
          data: { score: item.score },
        });
      }
    }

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

  private encodeLeadSource(source: string): number {
    const mapped: Record<string, number> = {
      "crm": 1.0,
      "csv": 2.0,
      "csv-excel": 3.0,
      "webhook": 4.0,
      "google-sheets": 5.0,
    };
    return mapped[source.toLowerCase()] || 0.0;
  }

  private encodeLeadStatus(status: string): number {
    const mapped: Record<string, number> = {
      "new": 1.0,
      "contacted": 2.0,
      "qualified": 3.0,
      "won": 4.0,
      "lost": 5.0,
    };
    return mapped[status.toLowerCase()] || 0.0;
  }

  private encodeApplicantStage(stage: string): number {
    const mapped: Record<string, number> = {
      "applied": 1.0,
      "screening": 2.0,
      "interview": 3.0,
      "offer": 4.0,
      "hired": 5.0,
      "rejected": 6.0,
    };
    return mapped[stage.toLowerCase()] || 0.0;
  }

  private encodeApplicantSource(source: string): number {
    const mapped: Record<string, number> = {
      "google-form": 1.0,
      "workday": 2.0,
      "greenhouse": 3.0,
      "csv-link": 4.0,
      "google-sheets": 5.0,
      "webhook": 6.0,
    };
    return mapped[source.toLowerCase()] || 0.0;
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
    }, {
      headers: this.getMlHeaders(),
    });
    return res.data;
  }

  async getModelInfo(tenantId: string, dataType: "leads" | "applicants") {
    if (!this.mlBaseUrl) {
      return null;
    }

    try {
      const res = await axios.get(`${this.mlBaseUrl}/models/${tenantId}/${dataType}`, { headers: this.getMlHeaders() });
      return res.data;
    } catch {
      return null;
    }
  }

  async rollbackModel(tenantId: string, dataType: "leads" | "applicants") {
    if (!this.mlBaseUrl) {
      throw new Error("ML_SERVICE_URL is not configured.");
    }

    const res = await axios.post(`${this.mlBaseUrl}/models/${tenantId}/${dataType}/rollback`, {}, { headers: this.getMlHeaders() });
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

  async buildSalesInsightAnalysis(
    input: SalesInsightInput,
    options?: { forceRefresh?: boolean },
  ): Promise<SalesInsightResult> {
    if (!options?.forceRefresh) {
      const cached = await this.getCachedSalesInsight(input.tenantId);
      if (cached && cached.currencyCode === input.currencyCode && this.isFresh(cached.generatedAt)) {
        return cached;
      }
    }

    const generated = await this.generateOpenAiSalesInsight(input);
    const result = generated ?? this.buildHeuristicSalesInsight(input);
    await this.cacheSalesInsight(input.tenantId, result);
    return result;
  }

  private async getCachedSalesInsight(tenantId: string): Promise<SalesInsightResult | null> {
    const session = await this.prisma.onboardingSession.findUnique({
      where: { tenantId },
      select: { answers: true },
    });

    if (!session?.answers || typeof session.answers !== "object" || Array.isArray(session.answers)) {
      return null;
    }

    const cached = (session.answers as CachedDashboardAnalysisEnvelope)._system?.salesInsight;
    if (!cached || typeof cached !== "object") return null;
    return this.isSalesInsightResult(cached) ? cached : null;
  }

  private async cacheSalesInsight(tenantId: string, result: SalesInsightResult) {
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
          _system: { ...existingSystem, salesInsight: result },
        },
      },
    });
  }

  private async generateOpenAiSalesInsight(input: SalesInsightInput): Promise<SalesInsightResult | null> {
    const apiKey = process.env.OPENROUTER_API_KEY?.trim();
    if (!apiKey) {
      this.logger.debug(`OpenRouter sales insight skipped for tenant ${input.tenantId}: OPENROUTER_API_KEY not configured.`);
      return null;
    }

    this.logger.log(`OpenRouter sales insight requested for tenant ${input.tenantId} | model=${this.openRouterModel}`);

    try {
      const response = await axios.post(
        `${this.openRouterBaseUrl}/chat/completions`,
        {
          model: this.openRouterModel,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                "You are a concise restaurant business analyst. Return JSON only with keys: summary (1 sentence, max 20 words), insights (array of exactly 3 strings, max 12 words each), recommendation (1 actionable sentence, max 15 words), riskLevel (low|medium|high). Use plain language a non-technical business owner understands. All money in the provided currency.",
            },
            {
              role: "user",
              content: JSON.stringify({
                currency: input.currencyCode,
                period: input.periodLabel,
                totalRevenue: input.totalRevenue,
                covers: input.covers,
                netProfit: input.netProfit,
                profitMargin: `${input.profitMargin.toFixed(1)}%`,
                foodCostPercent: `${input.foodCostPct.toFixed(1)}%`,
                laborCostPercent: `${input.laborCostPct.toFixed(1)}%`,
                revenueByChannel: input.revenueComponents.map((c) => ({
                  channel: c.name,
                  revenue: c.value,
                  share: `${c.percentage.toFixed(1)}%`,
                })),
              }),
            },
          ],
        },
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "HTTP-Referer": "https://zitboard.dev",
            "X-Title": "ZitBoard Dashboard Platform",
          },
          timeout: Number(process.env.OPENROUTER_TIMEOUT_MS || 30000),
        },
      );

      const content = response.data?.choices?.[0]?.message?.content;
      const parsed = this.parseJsonObject(content);
      if (!parsed) return null;

      const summary = this.toSingleLineString(parsed.summary);
      const insights = this.toStringArray(parsed.insights, 3);
      const recommendation = this.toSingleLineString(parsed.recommendation);
      const riskLevel = this.toRiskLevel(parsed.riskLevel);

      if (!summary || insights.length === 0 || !recommendation || !riskLevel) return null;

      this.logger.log(`OpenRouter sales insight succeeded for tenant ${input.tenantId}`);
      return { model: this.openRouterModel, summary, insights, recommendation, riskLevel, source: "openrouter", generatedAt: new Date().toISOString(), currencyCode: input.currencyCode };
    } catch (error) {
      this.logger.warn(`OpenRouter sales insight fell back to heuristics for tenant ${input.tenantId}: ${(error as Error).message}`);
      return null;
    }
  }

  private buildHeuristicSalesInsight(input: SalesInsightInput): SalesInsightResult {
    const { currencyCode, totalRevenue, covers, netProfit, profitMargin, foodCostPct, laborCostPct, revenueComponents } = input;
    const topChannel = revenueComponents.length > 0 ? revenueComponents.sort((a, b) => b.value - a.value)[0] : null;
    const riskLevel: SalesInsightResult["riskLevel"] = profitMargin >= 15 ? "low" : profitMargin >= 5 ? "medium" : "high";

    return {
      model: "heuristic-sales-v1",
      summary: `Revenue of ${this.formatCurrency(totalRevenue, currencyCode)} across ${covers} covers yielded a ${profitMargin.toFixed(1)}% profit margin.`,
      insights: [
        topChannel ? `${topChannel.name} drives ${topChannel.percentage.toFixed(0)}% of total revenue.` : "Revenue is spread across multiple channels.",
        `Food cost is ${foodCostPct.toFixed(1)}% and labor cost is ${laborCostPct.toFixed(1)}% of revenue.`,
        `Net profit is ${this.formatCurrency(netProfit, currencyCode)} for this period.`,
      ],
      recommendation: profitMargin < 10
        ? "Review food and labor costs to improve profit margin."
        : topChannel && topChannel.percentage > 70
          ? `Diversify revenue beyond ${topChannel.name} to reduce channel risk.`
          : "Maintain current cost structure and focus on volume growth.",
      riskLevel,
      source: "heuristic",
      generatedAt: new Date().toISOString(),
      currencyCode,
    };
  }

  private isSalesInsightResult(value: unknown): value is SalesInsightResult {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const c = value as Partial<SalesInsightResult>;
    return (
      typeof c.model === "string" &&
      typeof c.summary === "string" &&
      Array.isArray(c.insights) &&
      typeof c.recommendation === "string" &&
      typeof c.generatedAt === "string" &&
      typeof c.currencyCode === "string" &&
      (c.riskLevel === "low" || c.riskLevel === "medium" || c.riskLevel === "high")
    );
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
    const apiKey = process.env.OPENROUTER_API_KEY?.trim();
    if (!apiKey) {
      this.logger.debug(
        `OpenRouter dashboard analysis skipped for tenant ${input.tenantId}: OPENROUTER_API_KEY is not configured.`,
      );
      return null;
    }

    this.logger.log(
      `OpenRouter dashboard analysis requested for tenant ${input.tenantId} | model=${this.openRouterModel}`,
    );

    try {
      const response = await axios.post(
        `${this.openRouterBaseUrl}/chat/completions`,
        {
          model: this.openRouterModel,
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
            "HTTP-Referer": "https://zitboard.dev",
            "X-Title": "ZitBoard Dashboard Platform",
          },
          timeout: Number(process.env.OPENROUTER_TIMEOUT_MS || 30000),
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
        `OpenRouter dashboard analysis succeeded for tenant ${input.tenantId} | model=${this.openRouterModel}`,
      );
      return {
        model: this.openRouterModel,
        summary,
        highlights,
        actions,
        riskLevel,
        source: "openrouter",
        generatedAt: new Date().toISOString(),
        salesCurrencyCode: input.salesCurrencyCode,
      };
    } catch (error) {
      this.logger.warn(
        `OpenRouter dashboard analysis fell back to heuristics for tenant ${input.tenantId} | model=${this.openRouterModel} | ${(error as Error).message}`,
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

  async queryCleanedContext(tenantId: string, queryText: string, limit = 3): Promise<any[]> {
    if (!this.mlBaseUrl) {
      this.logger.warn("ML_SERVICE_URL not configured. Cannot perform semantic search.");
      return [];
    }

    try {
      const response = await axios.post(`${this.mlBaseUrl}/embed`, { text: queryText }, { headers: this.getMlHeaders() });
      const embedding: number[] = response.data.embedding;
      const embeddingStr = `[${embedding.join(",")}]`;

      const results = await this.prisma.$queryRaw<any[]>`
        SELECT "id", "source", "externalId", "canonicalMetadata", "cleanedContent",
               1 - ("embedding" <=> ${embeddingStr}::vector) AS similarity
        FROM "CleanedContext"
        WHERE "tenantId" = ${tenantId}
        ORDER BY "embedding" <=> ${embeddingStr}::vector ASC
        LIMIT ${limit}
      `;

      return results.filter((r) => r.similarity >= 0.70);
    } catch (err) {
      this.logger.error(`Semantic search query failed: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }
}
