import {
  PublicGoogleSheetIssue,
  extractGoogleSpreadsheetId,
  fetchPublicGoogleSheetRows,
} from "./google-sheets-public";

describe("google-sheets-public", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("extracts the spreadsheet id from a standard edit url", () => {
    expect(
      extractGoogleSpreadsheetId("https://docs.google.com/spreadsheets/d/abc123-XYZ/edit?usp=sharing"),
    ).toBe("abc123-XYZ");
  });

  it("downloads and parses public CSV rows from a Google Sheets link", async () => {
    const fetchSpy = jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => "Name,Amount\nAcme,1200\nGlobex,980\n",
    } as never);

    const rows = await fetchPublicGoogleSheetRows(
      "https://docs.google.com/spreadsheets/d/abc123/edit?usp=sharing&gid=456",
    );

    expect(fetchSpy).toHaveBeenCalledWith(
      "https://docs.google.com/spreadsheets/d/abc123/export?format=csv&gid=456",
      expect.objectContaining({ method: "GET", redirect: "follow" }),
    );
    expect(rows).toEqual([
      ["Name", "Amount"],
      ["Acme", "1200"],
      ["Globex", "980"],
    ]);
  });

  it("treats an html response as a permissions issue", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => "<!doctype html><html><body>Sign in</body></html>",
    } as never);

    await expect(
      fetchPublicGoogleSheetRows("https://docs.google.com/spreadsheets/d/abc123/edit?usp=sharing"),
    ).rejects.toEqual(
      new PublicGoogleSheetIssue(
        "GOOGLE_SHEETS_PERMISSION_DENIED",
        "Google Sheets returned an HTML sign-in page instead of CSV data. Share the sheet publicly or with the configured Google identity.",
      ),
    );
  });
});
