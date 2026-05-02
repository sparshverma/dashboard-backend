import { Controller, Get, Req, UseGuards } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/roles.decorator";
import { TenantRequest } from "../common/tenant-context";

type TableAuditRow = {
  table: string;
  tenantIds: string[];
  rowCount: number;
  queryError: string | null;
};

@Controller("admin")
@UseGuards(JwtAuthGuard, RolesGuard)
export class AdminController {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * GET /api/admin/tenant-audit
   *
   * Returns, for each tenant-scoped table, the distinct tenantIds present and
   * their row counts. Restricted to `owner` role only.
   *
   * Useful for verifying that the authenticated session's tenantId matches the
   * rows actually stored, and for spotting cross-tenant data leaks during QA.
   */
  @Get("tenant-audit")
  @Roles("owner")
  async tenantAudit(@Req() req: TenantRequest) {
    const callerTenantId = req.tenantId;

    const tables: Array<{ name: string; query: () => Promise<{ tenantId: string | null }[]> }> = [
      { name: "salesLead", query: () => this.prisma.salesLead.findMany({ select: { tenantId: true }, distinct: ["tenantId"] }) },
      { name: "applicant", query: () => this.prisma.applicant.findMany({ select: { tenantId: true }, distinct: ["tenantId"] }) },
      { name: "crmCompany", query: () => this.prisma.crmCompany.findMany({ select: { tenantId: true }, distinct: ["tenantId"] }) },
      { name: "crmContact", query: () => this.prisma.crmContact.findMany({ select: { tenantId: true }, distinct: ["tenantId"] }) },
      { name: "crmDeal", query: () => this.prisma.crmDeal.findMany({ select: { tenantId: true }, distinct: ["tenantId"] }) },
      { name: "ingestionJob", query: () => this.prisma.ingestionJob.findMany({ select: { tenantId: true }, distinct: ["tenantId"] }) },
      { name: "auditLog", query: () => this.prisma.auditLog.findMany({ select: { tenantId: true }, distinct: ["tenantId"] }) },
      { name: "onboardingSession", query: () => this.prisma.onboardingSession.findMany({ select: { tenantId: true }, distinct: ["tenantId"] }) },
      { name: "salesRecord", query: () => this.prisma.salesRecord.findMany({ select: { tenantId: true }, distinct: ["tenantId"] }).catch(() => []) },
    ];

    const rows: TableAuditRow[] = await Promise.all(
      tables.map(async ({ name, query }) => {
        try {
          const distinct = await query();
          const tenantIds = distinct.map((r) => r.tenantId ?? "(null)");

          const countResult = await (this.prisma as unknown as Record<string, { count: (args: Record<string, unknown>) => Promise<number> }>)[name]
            .count({ where: { tenantId: callerTenantId } })
            .catch(() => -1);

          return { table: name, tenantIds, rowCount: countResult, queryError: null };
        } catch (err: unknown) {
          return {
            table: name,
            tenantIds: [],
            rowCount: -1,
            queryError: err instanceof Error ? err.message : String(err),
          };
        }
      }),
    );

    const hasCrossTenantData = rows.some(
      (r) => r.queryError === null && r.tenantIds.some((id) => id !== callerTenantId && id !== "(null)"),
    );

    return {
      callerTenantId,
      hasCrossTenantData,
      tables: rows.map((r) => ({
        ...r,
        queryError: r.queryError ?? null,
        callerRowCount: r.rowCount,
        tenantMatch: r.tenantIds.length === 0 || (r.tenantIds.length === 1 && r.tenantIds[0] === callerTenantId),
      })),
    };
  }
}
