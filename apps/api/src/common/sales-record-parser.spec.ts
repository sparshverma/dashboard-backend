import { parseSalesSheet } from "./sales-record-parser";

describe("parseSalesSheet", () => {
  it("should extract numeric columns as categories", () => {
    const rows = [
      ["Date", "Dine-in", "Delivery", "Takeaway"],
      ["2026-04-22", "$100", "50.5", "20"]
    ];

    const result = parseSalesSheet(rows);

    expect(result.records.length).toBe(1);
    const record = result.records[0];
    expect(record.recordDate.getFullYear()).toBe(2026);
    expect(record.recordDate.getMonth()).toBe(3); // April
    expect(record.recordDate.getDate()).toBe(22);
    expect(record.totalValue).toBe(170.5); // 100 + 50.5 + 20
    expect(record.categoryValues).toEqual({
      "Dine-in": 100,
      "Delivery": 50.5,
      "Takeaway": 20,
    });
  });

  it("should return fallback records for completely invalid rows", () => {
    const rows = [
      ["Date", "Dine-in", "Delivery"],
      ["invalid date", "not a number", "NaN"]
    ];

    const result = parseSalesSheet(rows);
    expect(result.records[0].totalValue).toBe(0);
    expect(result.records[0].categoryValues).toEqual({
      "Dine-in": 0,
      "Delivery": 0
    });
  });

  it("should gracefully handle missing or empty category values", () => {
    const rows = [
      ["Date", "Dine-in", "Delivery", "Takeaway"],
      ["2026-04-22", "100", "50", "25"]
    ];

    const result = parseSalesSheet(rows);

    expect(result.records.length).toBe(1);
    expect(result.records[0].totalValue).toBe(175);
    expect(result.records[0].categoryValues).toEqual({
      "Dine-in": 100,
      "Delivery": 50,
      "Takeaway": 25,
    });
  });

  it("should skip summary/total rows", () => {
    const rows = [
      ["Date", "Dine-In", "Delivery"],
      ["2026-01-01", "100", "50"],
      ["2026-01-02", "200", "75"],
      ["TOTAL / AVG", "300", "125"],
    ];
    const result = parseSalesSheet(rows);
    expect(result.records.length).toBe(2); // Not 3
    expect(result.records[0].categoryValues["Dine-In"]).toBe(100);
    expect(result.records[1].categoryValues["Dine-In"]).toBe(200);
  });

  it("should skip percentage columns like Food Cost %", () => {
    const rows = [
      ["Date", "Dine-In (₹)", "Food Cost %", "Labor Cost %"],
      ["2026-01-01", "₹41,226", "33.4%", "31.4%"],
    ];
    const result = parseSalesSheet(rows);
    expect(result.categories).toEqual(["Dine-In (₹)"]);
    expect(result.currencyCode).toBe("INR");
    expect(result.currencySymbol).toBe("₹");
    expect(result.records[0].categoryValues).not.toHaveProperty("Food Cost %");
  });

  it("should skip operational metrics like Covers and Avg Spend", () => {
    const rows = [
      ["Date", "Dine-In", "Covers", "Avg Spend"],
      ["2026-01-01", "100", "93", "763"],
    ];
    const result = parseSalesSheet(rows);
    expect(result.categories).toEqual(["Dine-In"]);
  });

  it("should skip Net Profit as a non-revenue column", () => {
    const rows = [
      ["Date", "Dine-In", "Net Profit"],
      ["2026-01-01", "100", "35"],
    ];
    const result = parseSalesSheet(rows);
    expect(result.categories).toEqual(["Dine-In"]);
  });

  it("should handle title rows above the header row", () => {
    const rows = [
      ["🍽  RESTAURANT — DAILY SALES TRACKER", "", "", ""],
      ["Date", "Dine-In", "Takeaway", "Total Revenue"],
      ["2026-01-01", "100", "50", "150"],
    ];
    const result = parseSalesSheet(rows);
    expect(result.records.length).toBe(1);
    expect(result.dateColumn).toBe("Date");
  });

  it("detects currency from row values even when the header is plain text", () => {
    const rows = [
      ["Date", "Revenue"],
      ["2026-04-21", "Rs. 12,400"],
      ["2026-04-22", "Rs. 15,900"],
    ];

    const result = parseSalesSheet(rows);

    expect(result.currencyCode).toBe("INR");
    expect(result.currencyDisplayName).toBe("Indian Rupees");
  });
});
