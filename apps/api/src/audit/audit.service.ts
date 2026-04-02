import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

type AuditLogInput = {
  tenantId: string;
  actorEmail?: string;
  action: string;
  resource: string;
  outcome: "success" | "failure";
  details?: string;
};

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async log(input: AuditLogInput) {
    try {
      await this.prisma.auditLog.create({
        data: {
          tenantId: input.tenantId,
          actorEmail: input.actorEmail,
          action: input.action,
          resource: input.resource,
          outcome: input.outcome,
          details: input.details,
        },
      });
    } catch (error) {
      // Do not break user flows if audit persistence fails.
      this.logger.warn(`Audit persistence failed: ${(error as Error).message}`);
    }
  }
}
