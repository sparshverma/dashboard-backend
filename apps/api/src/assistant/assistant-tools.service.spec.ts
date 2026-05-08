import { AssistantToolsService } from "./assistant-tools.service";

const makePrisma = (overrides: Record<string, unknown> = {}) => ({
  salesRecord: {
    findMany: jest.fn().mockResolvedValue([]),
    ...((overrides.salesRecord as object) ?? {}),
  },
  applicant: {
    findMany: jest.fn().mockResolvedValue([]),
    ...((overrides.applicant as object) ?? {}),
  },
});

describe("AssistantToolsService", () => {
  describe("querySalesSummary", () => {
    it("aggregates revenue, units and picks top product/channel", async () => {
      const prisma = makePrisma({
        salesRecord: {
          findMany: jest.fn().mockResolvedValue([
            { totalValue: 500, covers: 10, product: "PowerBank", channel: "Amazon" },
            { totalValue: 300, covers: 5, product: "Earbuds", channel: "Amazon" },
            { totalValue: 200, covers: 3, product: "PowerBank", channel: "Flipkart" },
          ]),
        },
      });
      const svc = new AssistantToolsService(prisma as never);
      const result = await svc.querySalesSummary("t1", {});

      expect(result.totalRevenue).toBe(1000);
      expect(result.unitsSold).toBe(18);
      expect(result.recordCount).toBe(3);
      expect(result.topProduct).toBe("PowerBank");
      expect(result.topChannel).toBe("Amazon");
    });

    it("returns zeros for empty data", async () => {
      const prisma = makePrisma();
      const svc = new AssistantToolsService(prisma as never);
      const result = await svc.querySalesSummary("t1", {});

      expect(result.totalRevenue).toBe(0);
      expect(result.unitsSold).toBe(0);
      expect(result.topProduct).toBeNull();
    });

    it("scopes query to tenantId", async () => {
      const findMany = jest.fn().mockResolvedValue([]);
      const prisma = makePrisma({ salesRecord: { findMany } });
      const svc = new AssistantToolsService(prisma as never);
      await svc.querySalesSummary("tenant-xyz", {});

      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ tenantId: "tenant-xyz" }) }),
      );
    });
  });

  describe("querySalesByProduct", () => {
    it("groups and sorts products by revenue descending", async () => {
      const prisma = makePrisma({
        salesRecord: {
          findMany: jest.fn().mockResolvedValue([
            { totalValue: 200, covers: 2, product: "Earbuds" },
            { totalValue: 700, covers: 7, product: "PowerBank" },
            { totalValue: 300, covers: 3, product: "Earbuds" },
          ]),
        },
      });
      const svc = new AssistantToolsService(prisma as never);
      const result = await svc.querySalesByProduct("t1", {}, 200);

      expect(result[0].product).toBe("PowerBank");
      expect(result[0].totalRevenue).toBe(700);
      expect(result[1].product).toBe("Earbuds");
      expect(result[1].totalRevenue).toBe(500);
      expect(result[1].avgRevenuePerUnit).toBe(100);
    });

    it("calculates avgRevenuePerUnit correctly", async () => {
      const prisma = makePrisma({
        salesRecord: {
          findMany: jest.fn().mockResolvedValue([
            { totalValue: 390, covers: 3, product: "PowerBank" },
          ]),
        },
      });
      const svc = new AssistantToolsService(prisma as never);
      const result = await svc.querySalesByProduct("t1", {}, 200);

      expect(result[0].avgRevenuePerUnit).toBe(130);
    });
  });

  describe("querySalesByChannel", () => {
    it("groups and sorts channels by revenue descending", async () => {
      const prisma = makePrisma({
        salesRecord: {
          findMany: jest.fn().mockResolvedValue([
            { totalValue: 1000, covers: 10, channel: "Amazon" },
            { totalValue: 400, covers: 4, channel: "Flipkart" },
          ]),
        },
      });
      const svc = new AssistantToolsService(prisma as never);
      const result = await svc.querySalesByChannel("t1", {}, 200);

      expect(result[0].channel).toBe("Amazon");
      expect(result[1].channel).toBe("Flipkart");
    });
  });

  describe("queryHiringSummary", () => {
    it("calculates hire rate and stage breakdown", async () => {
      const applicants = [
        { stage: "hired", source: "LinkedIn" },
        { stage: "hired", source: "LinkedIn" },
        { stage: "rejected", source: "Indeed" },
        { stage: "interview", source: "LinkedIn" },
      ];
      const prisma = makePrisma({ applicant: { findMany: jest.fn().mockResolvedValue(applicants) } });
      const svc = new AssistantToolsService(prisma as never);
      const result = await svc.queryHiringSummary("t1", {});

      expect(result.totalApplicants).toBe(4);
      expect(result.hired).toBe(2);
      expect(result.hireRate).toBe(50);
      expect(result.byStage.hired).toBe(2);
      expect(result.topSource).toBe("LinkedIn");
    });

    it("handles zero applicants gracefully", async () => {
      const prisma = makePrisma();
      const svc = new AssistantToolsService(prisma as never);
      const result = await svc.queryHiringSummary("t1", {});

      expect(result.totalApplicants).toBe(0);
      expect(result.hireRate).toBe(0);
    });
  });

  describe("execute dispatcher", () => {
    it("returns error for unknown tool name", async () => {
      const prisma = makePrisma();
      const svc = new AssistantToolsService(prisma as never);
      const result = await svc.execute("t1", "nonexistent_tool" as never, {});

      expect((result as { error: string }).error).toMatch(/Unknown tool/);
    });
  });
});
