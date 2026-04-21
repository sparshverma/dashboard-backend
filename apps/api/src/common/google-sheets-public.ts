export type PublicGoogleSheetIssueCode =
  | "GOOGLE_SHEETS_LINK_INVALID"
  | "GOOGLE_SHEETS_PERMISSION_DENIED"
  | "GOOGLE_SHEETS_READ_FAILED"
  | "GOOGLE_SHEETS_EMPTY";

export class PublicGoogleSheetIssue extends Error {
  constructor(
    public readonly code: PublicGoogleSheetIssueCode,
    message: string,
  ) {
    super(message);
    this.name = "PublicGoogleSheetIssue";
  }
}

export function extractGoogleSpreadsheetId(link: string): string | null {
  const text = String(link || "").trim();
  if (!text) {
    return null;
  }

  const match = text.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match?.[1] || null;
}

function extractGoogleSheetGid(link: string): string | null {
  const text = String(link || "").trim();
  if (!text) {
    return null;
  }

  try {
    const url = new URL(text);
    return url.searchParams.get("gid");
  } catch {
    const match = text.match(/[?&#]gid=([0-9]+)/);
    return match?.[1] || null;
  }
}

function buildCsvExportUrl(link: string): string {
  const spreadsheetId = extractGoogleSpreadsheetId(link);
  if (!spreadsheetId) {
    throw new PublicGoogleSheetIssue("GOOGLE_SHEETS_LINK_INVALID", "Google Sheets link is invalid.");
  }

  const url = new URL(`https://docs.google.com/spreadsheets/d/${spreadsheetId}/export`);
  url.searchParams.set("format", "csv");

  const gid = extractGoogleSheetGid(link);
  if (gid) {
    url.searchParams.set("gid", gid);
  }

  return url.toString();
}

function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < csvText.length; index += 1) {
    const char = csvText[index];

    if (char === "\"") {
      if (inQuotes && csvText[index + 1] === "\"") {
        field += "\"";
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === "," && !inQuotes) {
      row.push(field);
      field = "";
      continue;
    }

    if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && csvText[index + 1] === "\n") {
        index += 1;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      continue;
    }

    field += char;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function looksLikeHtmlDocument(text: string) {
  const normalized = text.trim().toLowerCase();
  return normalized.startsWith("<!doctype html") || normalized.startsWith("<html");
}

export async function fetchPublicGoogleSheetRows(link: string): Promise<string[][]> {
  const csvUrl = buildCsvExportUrl(link);
  const response = await fetch(csvUrl, {
    method: "GET",
    redirect: "follow",
  });

  if (response.status === 401 || response.status === 403) {
    throw new PublicGoogleSheetIssue(
      "GOOGLE_SHEETS_PERMISSION_DENIED",
      "Google Sheets access was denied. Share the sheet publicly or with the configured Google identity.",
    );
  }

  if (response.status === 404) {
    throw new PublicGoogleSheetIssue(
      "GOOGLE_SHEETS_LINK_INVALID",
      "The configured Google Sheets link is invalid or no longer accessible.",
    );
  }

  if (!response.ok) {
    throw new PublicGoogleSheetIssue(
      "GOOGLE_SHEETS_READ_FAILED",
      `Failed to download the Google Sheet as CSV (status ${response.status}).`,
    );
  }

  const csvText = await response.text();
  if (!csvText.trim()) {
    throw new PublicGoogleSheetIssue("GOOGLE_SHEETS_EMPTY", "The configured Google Sheet is empty.");
  }

  if (looksLikeHtmlDocument(csvText)) {
    throw new PublicGoogleSheetIssue(
      "GOOGLE_SHEETS_PERMISSION_DENIED",
      "Google Sheets returned an HTML sign-in page instead of CSV data. Share the sheet publicly or with the configured Google identity.",
    );
  }

  const rows = parseCsvRows(csvText).filter((row) => row.some((cell) => cell.trim().length > 0));
  if (!rows.length) {
    throw new PublicGoogleSheetIssue("GOOGLE_SHEETS_EMPTY", "The configured Google Sheet has no rows.");
  }

  return rows;
}
