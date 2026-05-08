import { parseSalesSheet, hasSalesHeaders } from "./sales-record-parser";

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

describe("parseSalesSheet — long format (row-per-transaction)", () => {
  const DAILY_SALES_ROWS = [
    ["Date", "Product Name", "Category", "Channel", "Units Sold", "Revenue (₹)"],
    ["2026-04-01", "Wireless Earbuds", "Audio",       "Amazon",   "12", "29988"],
    ["2026-04-01", "Wireless Earbuds", "Audio",       "Flipkart",  "8", "19992"],
    ["2026-04-01", "Mechanical Keyboard", "Peripherals", "Amazon", "5", "22495"],
    ["2026-04-02", "Wireless Earbuds", "Audio",       "Amazon",   "15", "37485"],
  ];

  it("sets tableFormat to 'long'", () => {
    const result = parseSalesSheet(DAILY_SALES_ROWS);
    expect(result.tableFormat).toBe("long");
  });

  it("produces one record per row", () => {
    const result = parseSalesSheet(DAILY_SALES_ROWS);
    expect(result.records).toHaveLength(4);
  });

  it("encodes externalId as date|product|channel", () => {
    const result = parseSalesSheet(DAILY_SALES_ROWS);
    expect(result.records[0].externalId).toBe("2026-04-01|Wireless Earbuds|Amazon");
    expect(result.records[2].externalId).toBe("2026-04-01|Mechanical Keyboard|Amazon");
  });

  it("maps product name and channel correctly", () => {
    const result = parseSalesSheet(DAILY_SALES_ROWS);
    const r = result.records[0];
    expect(r.product).toBe("Wireless Earbuds");
    expect(r.channel).toBe("Amazon");
    expect(r.productCategory).toBe("Audio");
  });

  it("maps Units Sold into covers field", () => {
    const result = parseSalesSheet(DAILY_SALES_ROWS);
    expect(result.records[0].covers).toBe(12);
    expect(result.records[1].covers).toBe(8);
  });

  it("parses revenue into totalValue", () => {
    const result = parseSalesSheet(DAILY_SALES_ROWS);
    expect(result.records[0].totalValue).toBe(29988);
    expect(result.records[2].totalValue).toBe(22495);
  });

  it("uses product name as categoryValues key", () => {
    const result = parseSalesSheet(DAILY_SALES_ROWS);
    expect(result.records[0].categoryValues).toEqual({ "Wireless Earbuds": 29988 });
  });

  it("derives category list from unique product names", () => {
    const result = parseSalesSheet(DAILY_SALES_ROWS);
    expect(result.categories).toEqual(
      expect.arrayContaining(["Wireless Earbuds", "Mechanical Keyboard"]),
    );
    expect(result.categories).toHaveLength(2);
  });

  it("handles a channel-only long-format sheet (no product column)", () => {
    const rows = [
      ["Date", "Channel", "Revenue"],
      ["2026-04-01", "Amazon",   "50000"],
      ["2026-04-01", "Flipkart", "30000"],
    ];
    const result = parseSalesSheet(rows);
    expect(result.tableFormat).toBe("long");
    expect(result.records[0].channel).toBe("Amazon");
    expect(result.records[0].product).toBeNull();
    expect(result.records[0].externalId).toBe("2026-04-01|Amazon");
    expect(result.records[0].categoryValues).toEqual({ "Amazon": 50000 });
  });
});

describe("parseSalesSheet — wide format backward compatibility", () => {
  it("wide-format records have null product/channel/productCategory", () => {
    const rows = [
      ["Date", "Dine-in", "Delivery", "Takeaway"],
      ["2026-04-22", "100", "50", "25"],
    ];
    const result = parseSalesSheet(rows);
    expect(result.tableFormat).toBe("wide");
    expect(result.records[0].product).toBeNull();
    expect(result.records[0].channel).toBeNull();
    expect(result.records[0].productCategory).toBeNull();
  });
});

describe("hasSalesHeaders", () => {
  it("accepts a typical wide-format sales sheet (Date + revenue columns)", () => {
    const rows = [
      ["Date", "Dine-in", "Delivery", "Takeaway"],
      ["2026-04-22", "100", "50", "25"],
    ];
    expect(hasSalesHeaders(rows)).toBe(true);
  });

  it("accepts a long-format daily sales sheet (Date + Revenue column)", () => {
    const rows = [
      ["Date", "Product Name", "Channel", "Units Sold", "Revenue"],
      ["2026-04-22", "Wireless Earbuds", "Amazon", "12", "29988"],
    ];
    expect(hasSalesHeaders(rows)).toBe(true);
  });

  it("accepts a monthly sales sheet (Month + Revenue)", () => {
    const rows = [
      ["Month", "Category", "Revenue"],
      ["April 2026", "Audio", "150000"],
    ];
    expect(hasSalesHeaders(rows)).toBe(true);
  });

  it("rejects a product catalog sheet (no date column)", () => {
    const rows = [
      ["SKU", "Product Name", "Category", "MRP (₹)", "Selling Price (₹)", "COGS (₹)", "Gross Margin (₹)", "Margin %", "Status"],
      ["PG-WEB-01", "PixelGear Wireless Earbuds", "Audio", "2999", "2499", "820", "1679", "67.2%", "Active"],
    ];
    expect(hasSalesHeaders(rows)).toBe(false);
  });

  it("rejects a sheet with only one row (header only, no data)", () => {
    const rows = [["Date", "Revenue"]];
    expect(hasSalesHeaders(rows)).toBe(false);
  });

  it("rejects an empty sheet", () => {
    expect(hasSalesHeaders([])).toBe(false);
  });

  it("rejects a sheet with a date column but only skippable columns (Notes, Comments)", () => {
    const rows = [
      ["Date", "Notes", "Comments"],
      ["2026-04-22", "Some note", "Approved"],
    ];
    expect(hasSalesHeaders(rows)).toBe(false);
  });
});
