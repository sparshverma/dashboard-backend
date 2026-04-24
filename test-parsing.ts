import { PrismaClient } from "@prisma/client";
import { loadSalesRecordsFromGoogleSheet, persistSalesRecords } from "./apps/api/src/common/sales-google-sheets";

async function main() {
  try {
    const link = "https://docs.google.com/spreadsheets/d/1kcVfOcqSn0yP4o1HM9L0pM1irOIHVsQ_lEZoJqkD_HA/edit?usp=sharing";
    console.log("Loading sheet...");
    const parsed = await loadSalesRecordsFromGoogleSheet(link);
    console.log("Parsed categories:", parsed.categories);
    console.log("Parsed record count:", parsed.records.length);
    console.log("Last record:", parsed.records[parsed.records.length - 1]);
    console.log("Success!");
  } catch (err) {
    console.error("Error:", err);
  }
}
main();
