import { loadHiringApplicantsFromGoogleSheet } from "./hiring-google-sheets";
import { fetchPublicGoogleSheetRows } from "./google-sheets-public";

jest.mock("./google-sheets-public", () => ({
  ...jest.requireActual("./google-sheets-public"),
  fetchPublicGoogleSheetRows: jest.fn(),
  extractGoogleSpreadsheetId: () => "mock-id",
}));

describe("loadHiringApplicantsFromGoogleSheet", () => {
  const mockDefaults = { source: "website", stage: "applied" as const };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should extract email using content heuristic when no headers exist", async () => {
    const rows = [
      ["1", "John Doe", "Engineer", "john.doe@example.com"],
      ["2", "Jane Smith", "Designer", "jane.smith@test.org"]
    ];
    
    (fetchPublicGoogleSheetRows as jest.Mock).mockResolvedValue(rows);

    const result = await loadHiringApplicantsFromGoogleSheet("https://docs.google.com/spreadsheets/d/mock-id/edit", mockDefaults);
    
    expect(result.length).toBe(2);
    expect(result[0].email).toBe("john.doe@example.com");
    expect(result[1].email).toBe("jane.smith@test.org");
  });

  it("should detect source using keyword matching when no headers exist", async () => {
    const rows = [
      ["1", "John Doe", "john@example.com", "LinkedIn"],
      ["2", "Jane Smith", "jane@example.com", "Walk-in referral"]
    ];
    
    (fetchPublicGoogleSheetRows as jest.Mock).mockResolvedValue(rows);

    const result = await loadHiringApplicantsFromGoogleSheet("https://docs.google.com/spreadsheets/d/mock-id/edit", mockDefaults);
    
    expect(result[0].source).toBe("linkedin");
    expect(result[1].source).toBe("walk-in");
  });

  it("should detect stage using keyword matching when no headers exist", async () => {
    const rows = [
      ["1", "John Doe", "john@example.com", "Screening call completed"],
      ["2", "Jane Smith", "jane@example.com", "Offer Accepted"]
    ];
    
    (fetchPublicGoogleSheetRows as jest.Mock).mockResolvedValue(rows);

    const result = await loadHiringApplicantsFromGoogleSheet("https://docs.google.com/spreadsheets/d/mock-id/edit", mockDefaults);
    
    expect(result[0].stage).toBe("screening");
    expect(result[1].stage).toBe("offer");
  });

  it("should parse application dates when a date column is present", async () => {
    const rows = [
      ["Applicant ID", "Name", "Email", "Applied At", "Stage"],
      ["1", "John Doe", "john@example.com", "2026-01-05", "Interview"],
    ];

    (fetchPublicGoogleSheetRows as jest.Mock).mockResolvedValue(rows);

    const result = await loadHiringApplicantsFromGoogleSheet("https://docs.google.com/spreadsheets/d/mock-id/edit", mockDefaults);

    expect(result[0].appliedAt?.toISOString()).toBe("2026-01-05T00:00:00.000Z");
  });
});
