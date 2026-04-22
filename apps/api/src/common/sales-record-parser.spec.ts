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
    expect(record.recordDate.toISOString().startsWith("2026-04-22")).toBe(true);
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
      ["2026-04-22", "100", "", undefined as any]
    ];

    const result = parseSalesSheet(rows);

    expect(result.records.length).toBe(1);
    expect(result.records[0].totalValue).toBe(100);
    expect(result.records[0].categoryValues).toEqual({
      "Dine-in": 100,
      "Delivery": 0,
      "Takeaway": 0,
    });
  });
});

