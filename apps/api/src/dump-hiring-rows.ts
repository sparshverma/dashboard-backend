import { fetchPublicGoogleSheetRows } from './common/google-sheets-public';
import { extractGoogleSpreadsheetId } from './common/google-sheets-public';

const hiringLink = 'https://docs.google.com/spreadsheets/d/1h5s0cX8RhL6UniX3sSBfJcsQ3IYFVbddwtAqV3k6of4/edit?usp=sharing';
const spreadsheetId = extractGoogleSpreadsheetId(hiringLink);

(async () => {
  try {
    const rows = await fetchPublicGoogleSheetRows(hiringLink);
    console.log("First 3 rows of hiring sheet:");
    rows.slice(0, 3).forEach(row => console.log(row));
  } catch (err) {
    console.error("Failed to fetch rows", err);
  }
})();
