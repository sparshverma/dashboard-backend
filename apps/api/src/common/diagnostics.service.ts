import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { getConfiguredSalesGoogleSheetsLink } from "./sales-google-sheets";
import { getConfiguredHiringGoogleSheets } from "./hiring-google-sheets";

/**
 * Tier-1 diagnostics service.
 *
 * Synthesised from agency-agent playbooks:
 *   - engineering-ai-data-remediation-engineer: "Make the failure mode of every silent path observable before fixing the path."
 *   - engineering-incident-response-commander: "Every catch-and-return-empty must emit a typed diagnostic, never a silent zero."
 *   - engineering-sre: "If the user sees an empty chart, the API must be able to tell them why in one round-trip."
 *
 * Returns a structured snapshot of why a tenant's analytics page might be empty,
 * covering: onboarding configuration, last sync outcome, in-DB row count, and
 * runtime credential availability.
 */

export type PluginKey = "sales" | "hiring";

export type LastSyncSnapshot = {
  status: "completed" | "failed" | "partial" | "running" | "pending" | "never";
  errorCode: string | null;
  errorMessage: string | null;
  importedCount: number;
  startedAt: string | null;
  completedAt: string | null;
};

export type AnalyticsDiagnosticsReport = {
  plugin: PluginKey;
  tenantId: string;
  onboarding: {
    configured: boolean;
    source: string | null;
    googleSheetsLinkPresent: boolean;
    googleSheetsLinkRedacted: string | null;
  };
  database: {
    rowCount: number;
    rowCountTable: string;
    queryError: string | null;
  };
  lastSync: LastSyncSnapshot;
  credentials: {
    googleServiceAccountAvailable: boolean;
    publishedCsvSupported: boolean;
  };
  recommendation: {
    code: string;
    message: string;
    actionable: boolean;
  };
};

@Injectable()
export class DiagnosticsService {
  private readonly logger = new Logger(DiagnosticsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async buildReport(tenantId: string, plugin: PluginKey): Promise<AnalyticsDiagnosticsReport> {
    const [onboarding, lastSync, database] = await Promise.all([
      this.collectOnboarding(tenantId, plugin),
      this.collectLastSync(tenantId, plugin),
      this.collectDatabase(tenantId, plugin),
    ]);

    const credentials = this.collectCredentials();
    const recommendation = this.deriveRecommendation({ onboarding, lastSync, database, credentials });

    return {
      plugin,
      tenantId,
      onboarding,
      database,
      lastSync,
      credentials,
      recommendation,
    };
  }

  private async collectOnboarding(
    tenantId: string,
    plugin: PluginKey,
  ): Promise<AnalyticsDiagnosticsReport["onboarding"]> {
    try {
      if (plugin === "sales") {
        const session = await this.prisma.onboardingSession.findUnique({
          where: { tenantId },
          select: { answers: true },
        });
        const answers = session?.answers as Record<string, unknown> | null | undefined;
        const salesStep = answers?.["sales-required"] as Record<string, unknown> | null | undefined;
        const source = salesStep?.source && typeof salesStep.source === "string" ? salesStep.source.trim() : null;
        const link = salesStep?.googleSheetsLink && typeof salesStep.googleSheetsLink === "string" ? salesStep.googleSheetsLink.trim() : null;

        const isConfigured = source === "google-sheets" ? !!link : !!source;

        return {
          configured: isConfigured,
          source,
          googleSheetsLinkPresent: link !== null,
          googleSheetsLinkRedacted: link ? redactSheetLink(link) : null,
        };
      }

      const session = await this.prisma.onboardingSession.findUnique({
        where: { tenantId },
        select: { answers: true },
      });
      const answers = session?.answers as Record<string, unknown> | null | undefined;
      const hiringStep = answers?.["hiring-required"] as Record<string, unknown> | null | undefined;
      const source = hiringStep?.source && typeof hiringStep.source === "string" ? hiringStep.source.trim() : null;
      const link = hiringStep?.googleSheetsLink && typeof hiringStep.googleSheetsLink === "string" ? hiringStep.googleSheetsLink.trim() : null;

      const isConfigured = source === "google-sheets" ? !!link : !!source;

      return {
        configured: isConfigured,
        source,
        googleSheetsLinkPresent: link !== null,
        googleSheetsLinkRedacted: link ? redactSheetLink(link) : null,
      };
    } catch (error) {
      this.logger.warn(`Failed to collect onboarding diagnostics for ${plugin}/${tenantId}: ${(error as Error).message}`);
      return {
        configured: false,
        source: null,
        googleSheetsLinkPresent: false,
        googleSheetsLinkRedacted: null,
      };
    }
  }

  private async collectLastSync(tenantId: string, plugin: PluginKey): Promise<LastSyncSnapshot> {
    try {
      const job = await this.prisma.ingestionJob.findFirst({
        where: { tenantId, plugin },
        orderBy: { createdAt: "desc" },
      });

      if (!job) {
        return {
          status: "never",
          errorCode: null,
          errorMessage: null,
          importedCount: 0,
          startedAt: null,
          completedAt: null,
        };
      }

      const { code, message } = parseErrorMessage(job.errorMessage);

      return {
        status: job.status as LastSyncSnapshot["status"],
        errorCode: code,
        errorMessage: message,
        importedCount: job.processed ?? 0,
        startedAt: job.startedAt?.toISOString() ?? null,
        completedAt: job.completedAt?.toISOString() ?? null,
      };
    } catch (error) {
      this.logger.warn(`Failed to read ingestion jobs for ${plugin}/${tenantId}: ${(error as Error).message}`);
      return {
        status: "never",
        errorCode: "INGESTION_JOB_QUERY_FAILED",
        errorMessage: (error as Error).message,
        importedCount: 0,
        startedAt: null,
        completedAt: null,
      };
    }
  }

  private async collectDatabase(
    tenantId: string,
    plugin: PluginKey,
  ): Promise<AnalyticsDiagnosticsReport["database"]> {
    const rowCountTable = plugin === "sales" ? "salesRecord" : "applicant";
    try {
      const rowCount =
        plugin === "sales"
          ? await this.prisma.salesRecord.count({ where: { tenantId } })
          : await this.prisma.applicant.count({ where: { tenantId } });
      return { rowCount, rowCountTable, queryError: null };
    } catch (error) {
      const msg = (error as Error).message;
      this.logger.warn(`Failed to count ${rowCountTable} for ${plugin}/${tenantId}: ${msg}`);
      return { rowCount: 0, rowCountTable, queryError: msg };
    }
  }

  private collectCredentials(): AnalyticsDiagnosticsReport["credentials"] {
    return {
      googleServiceAccountAvailable: !!process.env.GOOGLE_SERVICE_ACCOUNT_JSON,
      publishedCsvSupported: true,
    };
  }

  private deriveRecommendation(parts: {
    onboarding: AnalyticsDiagnosticsReport["onboarding"];
    lastSync: LastSyncSnapshot;
    database: AnalyticsDiagnosticsReport["database"];
    credentials: AnalyticsDiagnosticsReport["credentials"];
  }): AnalyticsDiagnosticsReport["recommendation"] {
    const { onboarding, lastSync, database, credentials } = parts;

    if (database.queryError) {
      return {
        code: "DB_TABLE_UNAVAILABLE",
        message: `Database table "${database.rowCountTable}" could not be queried. The migration may not have been applied. Check the deployment migration step and DIRECT_URL secret.`,
        actionable: true,
      };
    }

    if (!onboarding.configured) {
      return {
        code: "ONBOARDING_NOT_CONFIGURED",
        message: "No Google Sheets data source is configured for this tenant. Complete the onboarding flow and link a Google Sheet to populate analytics.",
        actionable: true,
      };
    }

    if (lastSync.status === "never") {
      return {
        code: "SYNC_NEVER_RAN",
        message: "Onboarding is configured but no sync has run yet. Trigger a manual sync (e.g. via the plugins refresh button) or wait for the next scheduled run.",
        actionable: true,
      };
    }

    if (lastSync.status === "failed" && lastSync.errorCode) {
      const friendly = mapErrorCodeToActionable(lastSync.errorCode, lastSync.errorMessage, credentials);
      return friendly;
    }

    if (database.rowCount === 0) {
      return {
        code: "SHEET_PARSED_EMPTY",
        message: "Sync completed but no rows were imported. Check that the linked Google Sheet contains data rows under recognised headers (Date, Total/Revenue, plus optional category columns).",
        actionable: true,
      };
    }

    return {
      code: "OK",
      message: `Pipeline healthy. ${database.rowCount} row(s) in ${database.rowCountTable}.`,
      actionable: false,
    };
  }
}

function parseErrorMessage(raw: string | null | undefined): { code: string | null; message: string | null } {
  if (!raw) return { code: null, message: null };
  const idx = raw.indexOf("|");
  if (idx === -1) return { code: null, message: raw };
  return { code: raw.slice(0, idx), message: raw.slice(idx + 1) };
}

function redactSheetLink(link: string): string {
  // Show only the spreadsheet ID, no query params or hash.
  const match = link.match(/\/d\/([a-zA-Z0-9-_]+)/);
  if (match) return `https://docs.google.com/spreadsheets/d/${match[1]}/...`;
  return link.length > 60 ? `${link.slice(0, 60)}...` : link;
}

function mapErrorCodeToActionable(
  code: string,
  message: string | null,
  credentials: AnalyticsDiagnosticsReport["credentials"],
): AnalyticsDiagnosticsReport["recommendation"] {
  const fallbackMessage = message ?? `Sync failed with code ${code}.`;

  switch (code) {
    case "GOOGLE_SHEETS_LINK_INVALID":
      return {
        code,
        message: "The configured Google Sheets link is invalid or unreachable. Re-paste the share URL in onboarding.",
        actionable: true,
      };
    case "GOOGLE_SHEETS_PERMISSION_DENIED":
      return {
        code,
        message: credentials.googleServiceAccountAvailable
          ? "Google Sheets access denied. Share the sheet with the service account email (Viewer role) or publish it to the web (File → Share → Publish to web)."
          : "Google Sheets access denied and no service-account credentials are configured on the server. Either publish the sheet to the web (File → Share → Publish to web) or set GOOGLE_SERVICE_ACCOUNT_JSON on the API.",
        actionable: true,
      };
    case "GOOGLE_SHEETS_EMPTY":
    case "SHEET_UNRECOGNIZED_SCHEMA":
      return {
        code,
        message: fallbackMessage,
        actionable: true,
      };
    case "GOOGLE_SERVICE_ACCOUNT_INVALID":
      return {
        code,
        message: "GOOGLE_SERVICE_ACCOUNT_JSON is set on the server but is not a valid service-account key. Replace it with a properly-formatted JSON key.",
        actionable: true,
      };
    case "GOOGLE_ADC_AUTH_FAILED":
      return {
        code,
        message: "Google Application Default Credentials authentication failed. Set GOOGLE_SERVICE_ACCOUNT_JSON on the API or use a published sheet link.",
        actionable: true,
      };
    case "SYNC_NO_CONFIG":
      return {
        code,
        message: "No data source is configured for this tenant. Complete onboarding to link a sheet.",
        actionable: true,
      };
    default:
      return {
        code,
        message: fallbackMessage,
        actionable: true,
      };
  }
}
