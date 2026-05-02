import { DiagnosticsService } from "./diagnostics.service";

describe("DiagnosticsService", () => {
  const buildPrismaMock = () => ({
    onboardingSession: { findUnique: jest.fn() },
    ingestionJob: { findFirst: jest.fn() },
    salesRecord: { count: jest.fn() },
    applicant: { count: jest.fn() },
  });

  const tenantId = "tenant-a";

  afterEach(() => {
    jest.clearAllMocks();
    delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  });

  it("recommends ONBOARDING_NOT_CONFIGURED when no Google Sheets link is configured for sales", async () => {
    const prisma = buildPrismaMock();
    prisma.onboardingSession.findUnique.mockResolvedValue({ answers: {} });
    prisma.ingestionJob.findFirst.mockResolvedValue(null);
    prisma.salesRecord.count.mockResolvedValue(0);

    const service = new DiagnosticsService(prisma as never);
    const report = await service.buildReport(tenantId, "sales");

    expect(report.onboarding.configured).toBe(false);
    expect(report.lastSync.status).toBe("never");
    expect(report.database.rowCount).toBe(0);
    expect(report.recommendation.code).toBe("ONBOARDING_NOT_CONFIGURED");
  });

  it("recommends SYNC_NEVER_RAN when onboarding is configured but no jobs have run", async () => {
    const prisma = buildPrismaMock();
    prisma.onboardingSession.findUnique.mockResolvedValue({
      answers: { "sales-required": { source: "google-sheets", googleSheetsLink: "https://docs.google.com/spreadsheets/d/abc123/edit" } },
    });
    prisma.ingestionJob.findFirst.mockResolvedValue(null);
    prisma.salesRecord.count.mockResolvedValue(0);

    const service = new DiagnosticsService(prisma as never);
    const report = await service.buildReport(tenantId, "sales");

    expect(report.onboarding.configured).toBe(true);
    expect(report.onboarding.googleSheetsLinkRedacted).toContain("abc123");
    expect(report.recommendation.code).toBe("SYNC_NEVER_RAN");
  });

  it("surfaces the typed sync error when the last job failed", async () => {
    const prisma = buildPrismaMock();
    prisma.onboardingSession.findUnique.mockResolvedValue({
      answers: { "sales-required": { source: "google-sheets", googleSheetsLink: "https://docs.google.com/spreadsheets/d/abc123/edit" } },
    });
    prisma.ingestionJob.findFirst.mockResolvedValue({
      status: "failed",
      processed: 0,
      errorMessage: "GOOGLE_SHEETS_PERMISSION_DENIED|Sheet is private",
      startedAt: new Date("2026-04-30T00:00:00.000Z"),
      completedAt: new Date("2026-04-30T00:00:01.000Z"),
    });
    prisma.salesRecord.count.mockResolvedValue(0);

    const service = new DiagnosticsService(prisma as never);
    const report = await service.buildReport(tenantId, "sales");

    expect(report.lastSync.status).toBe("failed");
    expect(report.lastSync.errorCode).toBe("GOOGLE_SHEETS_PERMISSION_DENIED");
    expect(report.lastSync.errorMessage).toBe("Sheet is private");
    expect(report.recommendation.code).toBe("GOOGLE_SHEETS_PERMISSION_DENIED");
    // When no service account is configured, recommendation message guides user to publish-to-web
    expect(report.recommendation.message).toContain("publish");
  });

  it("recommends SHEET_PARSED_EMPTY when sync ran but DB rows are zero", async () => {
    const prisma = buildPrismaMock();
    prisma.onboardingSession.findUnique.mockResolvedValue({
      answers: { "sales-required": { source: "google-sheets", googleSheetsLink: "https://docs.google.com/spreadsheets/d/abc123/edit" } },
    });
    prisma.ingestionJob.findFirst.mockResolvedValue({
      status: "completed",
      processed: 0,
      errorMessage: null,
      startedAt: new Date(),
      completedAt: new Date(),
    });
    prisma.salesRecord.count.mockResolvedValue(0);

    const service = new DiagnosticsService(prisma as never);
    const report = await service.buildReport(tenantId, "sales");

    expect(report.recommendation.code).toBe("SHEET_PARSED_EMPTY");
  });

  it("returns OK when DB rows are present", async () => {
    const prisma = buildPrismaMock();
    prisma.onboardingSession.findUnique.mockResolvedValue({
      answers: { "sales-required": { source: "google-sheets", googleSheetsLink: "https://docs.google.com/spreadsheets/d/abc123/edit" } },
    });
    prisma.ingestionJob.findFirst.mockResolvedValue({
      status: "completed",
      processed: 42,
      errorMessage: null,
      startedAt: new Date(),
      completedAt: new Date(),
    });
    prisma.salesRecord.count.mockResolvedValue(42);

    const service = new DiagnosticsService(prisma as never);
    const report = await service.buildReport(tenantId, "sales");

    expect(report.database.rowCount).toBe(42);
    expect(report.recommendation.code).toBe("OK");
    expect(report.recommendation.actionable).toBe(false);
  });

  it("recommends DB_TABLE_UNAVAILABLE when count throws (table missing)", async () => {
    const prisma = buildPrismaMock();
    prisma.onboardingSession.findUnique.mockResolvedValue({ answers: {} });
    prisma.ingestionJob.findFirst.mockResolvedValue(null);
    prisma.salesRecord.count.mockRejectedValue(new Error("relation \"SalesRecord\" does not exist"));

    const service = new DiagnosticsService(prisma as never);
    const report = await service.buildReport(tenantId, "sales");

    expect(report.database.queryError).toContain("does not exist");
    expect(report.recommendation.code).toBe("DB_TABLE_UNAVAILABLE");
  });

  it("uses applicant table for hiring plugin", async () => {
    const prisma = buildPrismaMock();
    prisma.onboardingSession.findUnique.mockResolvedValue({
      answers: { "hiring-required": { source: "google-sheets", googleSheetsLink: "https://docs.google.com/spreadsheets/d/xyz/edit", stage: "applied" } },
    });
    prisma.ingestionJob.findFirst.mockResolvedValue({
      status: "completed",
      processed: 5,
      errorMessage: null,
      startedAt: new Date(),
      completedAt: new Date(),
    });
    prisma.applicant.count.mockResolvedValue(5);

    const service = new DiagnosticsService(prisma as never);
    const report = await service.buildReport(tenantId, "hiring");

    expect(report.plugin).toBe("hiring");
    expect(report.database.rowCountTable).toBe("applicant");
    expect(prisma.applicant.count).toHaveBeenCalledWith({ where: { tenantId } });
    expect(report.recommendation.code).toBe("OK");
  });

  it("reports googleServiceAccountAvailable=true when env is set", async () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '{"type":"service_account"}';
    const prisma = buildPrismaMock();
    prisma.onboardingSession.findUnique.mockResolvedValue({ answers: {} });
    prisma.ingestionJob.findFirst.mockResolvedValue(null);
    prisma.salesRecord.count.mockResolvedValue(0);

    const service = new DiagnosticsService(prisma as never);
    const report = await service.buildReport(tenantId, "sales");

    expect(report.credentials.googleServiceAccountAvailable).toBe(true);
  });
});
