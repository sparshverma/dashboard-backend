/**
 * Regression tests for the sheet-switch data merge bug.
 *
 * When a tenant changes their Google Sheet URL, the previous sync strategy
 * left orphaned records in the DB (upsert never deletes). Both datasets would
 * then appear merged in Sales Analytics.
 *
 * Fix: each sync function now calls deleteMany({ where: { tenantId } }) before
 * writing new rows — a strict replace/mirror strategy.
 */

import {
  syncSalesLeadsFromConfiguredGoogleSheet,
  syncSalesRecordsFromConfiguredGoogleSheet,
} from "./sales-google-sheets";

jest.mock("./google-sheets-public", () => ({
  fetchPublicGoogleSheetRows: jest.fn(),
  extractGoogleSpreadsheetId: jest.fn(() => "sheet-abc"),
  PublicGoogleSheetIssue: class extends Error {
    constructor(
      public code: string,
      message: string,
    ) {
      super(message);
    }
  },
}));

jest.mock("./google-sheets-auth", () => ({
  createGoogleSheetsClient: jest.fn(),
}));

jest.mock("./sheet-selector", () => ({
  selectBestSheetTab: jest.fn(() => "Sheet1"),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { fetchPublicGoogleSheetRows } = require("./google-sheets-public") as {
  fetchPublicGoogleSheetRows: jest.Mock;
};

const SHEET_LINK = "https://docs.google.com/spreadsheets/d/abc/edit";

function makeSession(link: string) {
  return {
    id: "session-1",
    answers: {
      "sales-required": {
        source: "google-sheets",
        googleSheetsLink: link,
      },
    },
  };
}

// ── Leads ─────────────────────────────────────────────────────────────────────

describe("syncSalesLeadsFromConfiguredGoogleSheet — replace strategy", () => {
  afterEach(() => jest.clearAllMocks());

  it("calls deleteMany before upserting leads", async () => {
    const callOrder: string[] = [];
    const prisma = {
      onboardingSession: { findUnique: jest.fn().mockResolvedValue(makeSession(SHEET_LINK)) },
      salesLead: {
        deleteMany: jest.fn().mockImplementation(async () => { callOrder.push("deleteMany"); return { count: 2 }; }),
        upsert: jest.fn().mockImplementation(async () => { callOrder.push("upsert"); return {}; }),
      },
    };

    fetchPublicGoogleSheetRows.mockResolvedValue([
      ["source", "externalId", "companyName", "valueEstimate", "status"],
      ["google-sheets", "lead-new-1", "BetaCorp", "9000", "won"],
    ]);

    await syncSalesLeadsFromConfiguredGoogleSheet(prisma as never, "tenant-1");

    expect(prisma.salesLead.deleteMany).toHaveBeenCalledWith({ where: { tenantId: "tenant-1" } });
    expect(prisma.salesLead.upsert).toHaveBeenCalled();
    expect(callOrder[0]).toBe("deleteMany");
    expect(callOrder.indexOf("deleteMany")).toBeLessThan(callOrder.indexOf("upsert"));
  });

  it("scopes deleteMany strictly to the requesting tenant", async () => {
    const deletedTenants: string[] = [];
    const prisma = {
      onboardingSession: { findUnique: jest.fn().mockResolvedValue(makeSession(SHEET_LINK)) },
      salesLead: {
        deleteMany: jest.fn().mockImplementation(async ({ where }: { where: { tenantId: string } }) => {
          deletedTenants.push(where.tenantId);
          return { count: 1 };
        }),
        upsert: jest.fn().mockResolvedValue({}),
      },
    };

    fetchPublicGoogleSheetRows.mockResolvedValue([
      ["source", "id", "company", "value", "status"],
      ["web", "x-1", "Acme", "1000", "new"],
    ]);

    await syncSalesLeadsFromConfiguredGoogleSheet(prisma as never, "tenant-abc");

    expect(deletedTenants).toEqual(["tenant-abc"]);
  });

  it("reflects only new-sheet leads after a source change", async () => {
    const db: string[] = ["old-lead-1", "old-lead-2"];

    const prisma = {
      onboardingSession: { findUnique: jest.fn().mockResolvedValue(makeSession(SHEET_LINK)) },
      salesLead: {
        deleteMany: jest.fn().mockImplementation(async () => { db.length = 0; return { count: 2 }; }),
        upsert: jest.fn().mockImplementation(async () => { db.push("new-lead"); return {}; }),
      },
    };

    fetchPublicGoogleSheetRows.mockResolvedValue([
      ["source", "externalId", "companyName", "valueEstimate", "status"],
      ["crm", "nl-1", "NewCo", "5000", "qualified"],
    ]);

    await syncSalesLeadsFromConfiguredGoogleSheet(prisma as never, "tenant-switch");

    expect(db).toEqual(["new-lead"]);
  });
});

// ── Records ───────────────────────────────────────────────────────────────────

describe("syncSalesRecordsFromConfiguredGoogleSheet — replace strategy", () => {
  afterEach(() => jest.clearAllMocks());

  function makeRecordPrisma(callOrder: string[]) {
    return {
      onboardingSession: {
        findUnique: jest.fn().mockResolvedValue(makeSession(SHEET_LINK)),
        update: jest.fn().mockResolvedValue({}),
      },
      onboardingStep: { upsert: jest.fn().mockResolvedValue({}) },
      salesRecord: {
        deleteMany: jest.fn().mockImplementation(async () => { callOrder.push("deleteMany"); return { count: 5 }; }),
        upsert: jest.fn().mockImplementation(async () => { callOrder.push("upsert"); return { id: "r1" }; }),
      },
      salesRecordCategory: { upsert: jest.fn().mockResolvedValue({}) },
    };
  }

  it("calls deleteMany before upserting records", async () => {
    const callOrder: string[] = [];
    const prisma = makeRecordPrisma(callOrder);

    fetchPublicGoogleSheetRows.mockResolvedValue([
      ["Date", "Dine-in", "Delivery"],
      ["2026-04-22", "100", "50"],
    ]);

    await syncSalesRecordsFromConfiguredGoogleSheet(prisma as never, "tenant-1");

    expect(prisma.salesRecord.deleteMany).toHaveBeenCalledWith({ where: { tenantId: "tenant-1" } });
    expect(prisma.salesRecord.upsert).toHaveBeenCalled();
    expect(callOrder[0]).toBe("deleteMany");
    expect(callOrder.indexOf("deleteMany")).toBeLessThan(callOrder.indexOf("upsert"));
  });

  it("scopes deleteMany strictly to the requesting tenant", async () => {
    const deletedTenants: string[] = [];
    const prisma = {
      onboardingSession: {
        findUnique: jest.fn().mockResolvedValue(makeSession(SHEET_LINK)),
        update: jest.fn().mockResolvedValue({}),
      },
      onboardingStep: { upsert: jest.fn().mockResolvedValue({}) },
      salesRecord: {
        deleteMany: jest.fn().mockImplementation(async ({ where }: { where: { tenantId: string } }) => {
          deletedTenants.push(where.tenantId);
          return { count: 3 };
        }),
        upsert: jest.fn().mockResolvedValue({ id: "r1" }),
      },
      salesRecordCategory: { upsert: jest.fn().mockResolvedValue({}) },
    };

    fetchPublicGoogleSheetRows.mockResolvedValue([
      ["Date", "Revenue"],
      ["2026-05-01", "200"],
    ]);

    await syncSalesRecordsFromConfiguredGoogleSheet(prisma as never, "tenant-xyz");

    expect(deletedTenants).toEqual(["tenant-xyz"]);
  });

  it("reflects only new-sheet records after a source change", async () => {
    const db: string[] = ["old-rec-1", "old-rec-2", "old-rec-3"];

    const prisma = {
      onboardingSession: {
        findUnique: jest.fn().mockResolvedValue(makeSession(SHEET_LINK)),
        update: jest.fn().mockResolvedValue({}),
      },
      onboardingStep: { upsert: jest.fn().mockResolvedValue({}) },
      salesRecord: {
        deleteMany: jest.fn().mockImplementation(async () => { db.length = 0; return { count: 3 }; }),
        upsert: jest.fn().mockImplementation(async () => { db.push("new-rec"); return { id: "new-rec" }; }),
      },
      salesRecordCategory: { upsert: jest.fn().mockResolvedValue({}) },
    };

    fetchPublicGoogleSheetRows.mockResolvedValue([
      ["Date", "Dine-in"],
      ["2026-05-01", "300"],
    ]);

    await syncSalesRecordsFromConfiguredGoogleSheet(prisma as never, "tenant-switch");

    expect(db).toEqual(["new-rec"]);
  });
});
