import { loadHiringApplicantsFromCsvLink } from "./hiring-csv-link";

describe("loadHiringApplicantsFromCsvLink", () => {
  const defaults = { source: "csv-link", stage: "applied" as const };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("parses appliedAt from CSV date columns", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      text: async () => "Applicant ID,Name,Email,Applied Date\n1,Jane Doe,jane@example.com,2026-02-01\n",
    } as Response);

    const result = await loadHiringApplicantsFromCsvLink("https://example.test/hiring.csv", defaults);

    expect(result[0]).toMatchObject({
      externalId: "1",
      fullName: "Jane Doe",
      email: "jane@example.com",
      appliedAt: new Date("2026-02-01T00:00:00.000Z"),
    });
  });
});
