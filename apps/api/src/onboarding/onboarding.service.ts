import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { MailService } from "../common/mail.service";
import { PrismaService } from "../prisma/prisma.service";
import { OnboardingProvisioningResult, OnboardingProvisioningService } from "./onboarding-provisioning.service";

type PluginScope = "sales" | "hiring" | "both";

const SALES_STATUSES = new Set(["new", "contacted", "qualified", "won", "lost"]);
const SALES_SOURCES = new Set(["crm", "csv", "csv-excel", "webhook", "google-sheets", "salesforce", "hubspot"]);
const HIRING_STAGES = new Set(["applied", "screening", "interview", "offer", "hired", "rejected"]);

type StepResponseRecord = {
  stepKey: string;
  payload: unknown;
  updatedAt: Date;
};

type OnboardingSessionRecord = {
  id: string;
  tenantId: string;
  status: string;
  pluginScope: string | null;
  currentStep: string | null;
  answers: unknown;
  completedAt: Date | null;
  stepResponses: StepResponseRecord[];
};

@Injectable()
export class OnboardingService {
  private readonly logger = new Logger(OnboardingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly provisioning: OnboardingProvisioningService,
    private readonly mail: MailService,
  ) {}

  private get db(): {
    onboardingSession: {
      findUnique(args: unknown): Promise<OnboardingSessionRecord | null>;
      upsert(args: unknown): Promise<OnboardingSessionRecord>;
      create(args: unknown): Promise<OnboardingSessionRecord>;
      update(args: unknown): Promise<OnboardingSessionRecord>;
    };
    onboardingStep: {
      upsert(args: unknown): Promise<unknown>;
    };
  } {
    return this.prisma as unknown as {
      onboardingSession: {
        findUnique(args: unknown): Promise<OnboardingSessionRecord | null>;
        upsert(args: unknown): Promise<OnboardingSessionRecord>;
        create(args: unknown): Promise<OnboardingSessionRecord>;
        update(args: unknown): Promise<OnboardingSessionRecord>;
      };
      onboardingStep: {
        upsert(args: unknown): Promise<unknown>;
      };
    };
  }

  async getStatus(tenantId: string) {
    const session = await this.db.onboardingSession.findUnique({
      where: { tenantId },
      include: {
        stepResponses: {
          orderBy: { updatedAt: "asc" },
          select: { stepKey: true, payload: true, updatedAt: true },
        },
      },
    });

    if (!session) {
      return {
        status: "not_started",
        pluginScope: null,
        currentStep: "plugin-selection",
        completedAt: null,
        steps: [],
      };
    }

    return {
      status: session.status,
      pluginScope: session.pluginScope,
      currentStep: session.currentStep,
      completedAt: session.completedAt,
      steps: session.stepResponses,
    };
  }

  async start(tenantId: string, pluginScope: PluginScope) {
    const session = await this.db.onboardingSession.upsert({
      where: { tenantId },
      create: {
        tenantId,
        status: "in_progress",
        pluginScope,
        currentStep: "plugin-selection",
        answers: {
          "plugin-selection": { pluginScope },
        },
      },
      update: {
        status: "in_progress",
        pluginScope,
        currentStep: "plugin-selection",
        completedAt: null,
      },
    });

    await this.db.onboardingStep.upsert({
      where: {
        sessionId_stepKey: {
          sessionId: session.id,
          stepKey: "plugin-selection",
        },
      },
      create: {
        sessionId: session.id,
        stepKey: "plugin-selection",
        payload: { pluginScope },
      },
      update: {
        payload: { pluginScope },
      },
    });

    return this.getStatus(tenantId);
  }

  async saveStep(tenantId: string, stepKey: string, payload: Record<string, unknown>) {
    const existingSession = await this.db.onboardingSession.findUnique({ where: { tenantId } });

    const session = existingSession
      ? existingSession
      : await this.db.onboardingSession.create({
          data: {
            tenantId,
            status: "in_progress",
            currentStep: "plugin-selection",
            answers: {},
          },
        });

    await this.validateStep(stepKey, payload, (session.pluginScope || payload.pluginScope || "") as string);

    const mergedAnswers = this.mergeAnswers(session.answers, stepKey, payload);

    await this.db.onboardingStep.upsert({
      where: {
        sessionId_stepKey: {
          sessionId: session.id,
          stepKey,
        },
      },
      create: {
        sessionId: session.id,
        stepKey,
        payload,
      },
      update: {
        payload,
      },
    });

    const pluginScope = this.resolvePluginScope(session.pluginScope, stepKey, payload);

    await this.db.onboardingSession.update({
      where: { id: session.id },
      data: {
        status: session.status === "completed" ? "completed" : "in_progress",
        currentStep: stepKey,
        pluginScope,
        answers: mergedAnswers,
      },
    });

    return this.getStatus(tenantId);
  }

  async complete(tenantId: string) {
    const session = await this.db.onboardingSession.findUnique({
      where: { tenantId },
      include: {
        stepResponses: {
          select: { stepKey: true },
        },
      },
    });

    if (!session) {
      throw new BadRequestException("Onboarding has not started");
    }

    const pluginScope = (session.pluginScope || "") as PluginScope;
    if (!pluginScope || !["sales", "hiring", "both"].includes(pluginScope)) {
      throw new BadRequestException("Plugin scope is required before completion");
    }

    const completedSteps = new Set(session.stepResponses.map((step) => step.stepKey));
    const required = this.requiredSteps(pluginScope);
    const missing = required.filter((key) => !completedSteps.has(key));

    if (missing.length > 0) {
      throw new BadRequestException(`Missing required onboarding steps: ${missing.join(", ")}`);
    }

    await this.db.onboardingSession.update({
      where: { id: session.id },
      data: {
        status: "completed",
        currentStep: "completed",
        completedAt: new Date(),
      },
    });

    let provisioning: OnboardingProvisioningResult | null = null;
    try {
      provisioning = await this.provisioning.provision(tenantId, pluginScope);
    } catch (error) {
      this.logger.error(`Provisioning failed for tenant ${tenantId}`, error instanceof Error ? error.stack : undefined);
    }

    const status = await this.getStatus(tenantId);

    void this.sendWelcomeEmailForTenant(tenantId, session.answers);

    return {
      ...status,
      provisioning,
    };
  }

  private requiredSteps(pluginScope: PluginScope): string[] {
    const baseSteps = ["plugin-selection", "common-workspace", "common-crm"];
    if (pluginScope === "sales") return [...baseSteps, "sales-required"];
    if (pluginScope === "hiring") return [...baseSteps, "hiring-required"];
    return [...baseSteps, "sales-required", "hiring-required"];
  }

  private resolvePluginScope(
    sessionScope: string | null,
    stepKey: string,
    payload: Record<string, unknown>,
  ): PluginScope | null {
    if (stepKey !== "plugin-selection") {
      return (sessionScope as PluginScope | null) || null;
    }

    const raw = String(payload.pluginScope || "");
    if (raw === "sales" || raw === "hiring" || raw === "both") {
      return raw;
    }

    return null;
  }

  private mergeAnswers(
    existing: unknown,
    stepKey: string,
    payload: Record<string, unknown>,
  ): Record<string, unknown> {
    const base = this.isObject(existing) ? existing : {};
    return {
      ...base,
      [stepKey]: payload,
    };
  }

  private async validateStep(stepKey: string, payload: Record<string, unknown>, pluginScopeRaw: string) {
    if (!this.isObject(payload)) {
      throw new BadRequestException("Step payload must be an object");
    }

    switch (stepKey) {
      case "plugin-selection": {
        const scope = String(payload.pluginScope || "");
        if (!["sales", "hiring", "both"].includes(scope)) {
          throw new BadRequestException("pluginScope must be sales, hiring, or both");
        }
        break;
      }
      case "common-workspace": {
        this.assertNonEmptyString(payload.organizationName, "organizationName");
        this.assertNonEmptyString(payload.firstName, "firstName");
        this.assertNonEmptyString(payload.lastName, "lastName");
        this.assertNonEmptyString(payload.displayName, "displayName");
        this.assertNonEmptyString(payload.location, "location");
        this.assertNonEmptyString(payload.timezone, "timezone");
        break;
      }
      case "common-crm": {
        this.assertNonEmptyString(payload.dedupKey, "dedupKey");
        break;
      }
      case "sales-required": {
        const scope = pluginScopeRaw as PluginScope;
        if (!(scope === "sales" || scope === "both")) {
          throw new BadRequestException("sales-required step is not valid for current plugin scope");
        }

        this.assertNonEmptyString(payload.source, "source");

        const source = String(payload.source || "");
        if (source === "crm" || source === "webhook" || source === "salesforce" || source === "hubspot") {
          this.assertNonEmptyString(payload.externalId, "externalId");
        }

        if (!SALES_SOURCES.has(source)) {
          throw new BadRequestException("source must be crm, csv, csv-excel, webhook, google-sheets, salesforce, or hubspot");
        }

        if (source === "google-sheets") {
          this.assertNonEmptyString(payload.googleSheetsLink, "googleSheetsLink");
        }

        const valueEstimate = String(payload.valueEstimate || "");
        if (!(valueEstimate === "low" || valueEstimate === "mid" || valueEstimate === "high") && typeof payload.valueEstimate !== "number") {
          throw new BadRequestException("valueEstimate must be low, mid, high, or a number");
        }

        const status = String(payload.status || "");
        if (!SALES_STATUSES.has(status)) {
          throw new BadRequestException("status must be one of new, contacted, qualified, won, lost");
        }
        break;
      }
      case "hiring-required": {
        const scope = pluginScopeRaw as PluginScope;
        if (!(scope === "hiring" || scope === "both")) {
          throw new BadRequestException("hiring-required step is not valid for current plugin scope");
        }

        this.assertNonEmptyString(payload.source, "source");
        const source = String(payload.source || "");

        if (source === "google-form" || source === "workday" || source === "greenhouse") {
          this.assertNonEmptyString(payload.externalId, "externalId");
        }

        const stage = String(payload.stage || "");
        if (!HIRING_STAGES.has(stage)) {
          throw new BadRequestException("stage must be one of applied, screening, interview, offer, hired, rejected");
        }

        const syncMode = String(payload.syncMode || "");
        if (syncMode === "upload") {
          this.assertNonEmptyString(payload.uploadFileName, "uploadFileName");
        } else if (syncMode === "csv-link") {
          this.assertNonEmptyString(payload.csvLink, "csvLink");
          try {
            const res = await fetch(String(payload.csvLink));
            if (!res.ok) {
              throw new BadRequestException("Failed to fetch CSV from the provided link. Ensure it is a direct raw download link.");
            }
            const csvText = await res.text();
            // Validate it's actually CSV-like (contains text)
            if (!csvText || csvText.trim() === "") {
               throw new BadRequestException("The provided CSV link returned empty data.");
            }
            payload.csvDataPreview = csvText.substring(0, 1000);
            payload.csvRowEstimate = csvText.split("\n").length;
          } catch (e) {
            throw new BadRequestException("Error reading CSV link: " + (e as Error).message);
          }
        } else if (syncMode === "google-sheets") {
          this.assertNonEmptyString(payload.googleSheetsLink, "googleSheetsLink");
        } else if (syncMode !== "webhook") {
          throw new BadRequestException("syncMode must be upload, csv-link, google-sheets, or webhook");
        }
        break;
      }
      case "review": {
        break;
      }
      default:
        throw new BadRequestException(`Unknown onboarding step: ${stepKey}`);
    }
  }

  private assertNonEmptyString(value: unknown, field: string) {
    if (typeof value !== "string" || value.trim().length === 0) {
      throw new BadRequestException(`${field} is required`);
    }
  }

  private isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  private async sendWelcomeEmailForTenant(tenantId: string, answers: unknown): Promise<void> {
    try {
      const membership = await this.prisma.membership.findFirst({
        where: { organization: { tenantId } },
        include: { user: { select: { email: true, fullName: true } } },
      });

      if (!membership?.user?.email) {
        this.logger.warn(`sendWelcomeEmailForTenant: no user found for tenant ${tenantId}`);
        return;
      }

      const { email, fullName } = membership.user;
      await this.mail.sendOnboardingComplete(email, fullName || email, answers);
    } catch (err) {
      this.logger.error(`sendWelcomeEmailForTenant failed for tenant ${tenantId}: ${String(err)}`);
    }
  }
}
