import { Logger } from "@nestjs/common";
import { createGoogleSheetsClient } from "./google-sheets-auth";

export type SheetPurpose = "sales" | "hiring";

export type SheetInfo = {
  title: string;
  gid: number;
};

const SALES_TAB_KEYWORDS = ["sales", "revenue", "transactions", "records", "orders", "log", "daily"];
const SALES_TAB_NEGATIVE_KEYWORDS = ["catalog", "catalogue", "product", "inventory", "config", "settings", "lookup"];
const HIRING_TAB_KEYWORDS = ["hiring", "applicants", "recruitment", "candidates", "applications", "hires"];

/**
 * Sheet Selector
 * 
 * Guided by the Pipeline Analyst agent:
 * "Data provenance is the first link in the chain of trust."
 * 
 * This utility identifies the most relevant tab in a spreadsheet for a specific purpose.
 */
export async function selectBestSheetTab(
  spreadsheetId: string,
  purpose: SheetPurpose,
): Promise<string> {
  const logger = new Logger("SheetSelector");
  const sheetsClient = await createGoogleSheetsClient(
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON,
    (m) => new Error(m),
    (m) => new Error(m),
  );

  const metadata = await sheetsClient.spreadsheets.get({ spreadsheetId });
  const sheets = metadata.data.sheets || [];

  if (sheets.length === 0) {
    return "Sheet1";
  }

  if (sheets.length === 1) {
    return sheets[0].properties?.title || "Sheet1";
  }

  const keywords = purpose === "sales" ? SALES_TAB_KEYWORDS : HIRING_TAB_KEYWORDS;
  const otherKeywords = purpose === "sales" ? HIRING_TAB_KEYWORDS : SALES_TAB_KEYWORDS;
  const negativeKeywords = purpose === "sales" ? SALES_TAB_NEGATIVE_KEYWORDS : [];

  // 1. Try exact keyword match or contains
  const matches = sheets
    .map((s) => ({
      title: s.properties?.title || "",
      score: 0,
    }))
    .map((s) => {
      const lower = s.title.toLowerCase();
      // Direct keyword match
      if (keywords.some((k) => lower.includes(k))) s.score += 10;
      // Negative match (it looks like the other purpose)
      if (otherKeywords.some((k) => lower.includes(k))) s.score -= 20;
      // Penalise catalog/config tabs that are not sales data
      if (negativeKeywords.some((k) => lower.includes(k))) s.score -= 15;
      return s;
    });

  const bestMatch = matches.sort((a, b) => b.score - a.score)[0];

  if (bestMatch.score > 0) {
    logger.log(`Auto-selected tab "${bestMatch.title}" for ${purpose} based on name match.`);
    return bestMatch.title;
  }

  // 2. Fallback: First tab
  const fallback = sheets[0].properties?.title || "Sheet1";
  logger.warn(`No clear ${purpose} tab found. Defaulting to first tab: "${fallback}".`);
  return fallback;
}

export function getSheetGid(title: string, spreadsheetId: string, sheetsClient: any): number | null {
  // This would need to be async or we can pre-fetch
  return null; 
}
