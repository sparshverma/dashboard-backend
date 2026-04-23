import { loadSalesRecordsFromGoogleSheet } from "./common/sales-google-sheets";
import { loadHiringApplicantsFromGoogleSheet } from "./common/hiring-google-sheets";

async function main() {
  try {
    const salesLink = "https://docs.google.com/spreadsheets/d/1kcVfOcqSn0yP4o1HM9L0pM1irOIHVsQ_lEZoJqkD_HA/edit?usp=sharing";
    const hiringLink = "https://docs.google.com/spreadsheets/d/1h5s0cX8RhL6UniX3sSBfJcsQ3IYFVbddwtAqV3k6of4/edit?usp=sharing";

    console.log("=== Testing Sales Parsing ===");
    try {
      const parsedSales = await loadSalesRecordsFromGoogleSheet(salesLink);
      console.log("Categories:", parsedSales.categories);
      console.log("Record Count:", parsedSales.records.length);
      if (parsedSales.records.length > 0) {
        console.log("Sample Record (First):", parsedSales.records[0]);
        console.log("Sample Record (Last):", parsedSales.records[parsedSales.records.length - 1]);
      }
    } catch (e) {
      console.error("Sales parsing failed:", e);
    }

    console.log("\n=== Testing Hiring Parsing ===");
    try {
      const parsedHiring = await loadHiringApplicantsFromGoogleSheet(hiringLink, { source: "website", stage: "applied" });
      console.log("Applicant Count:", parsedHiring.length);
      if (parsedHiring.length > 0) {
        console.log("Sample Applicant (First):", parsedHiring[0]);
        console.log("Sample Applicant (Last):", parsedHiring[parsedHiring.length - 1]);
      }
    } catch (e) {
      console.error("Hiring parsing failed:", e);
    }

  } catch (err) {
    console.error("Fatal Error:", err);
  }
}
main();
