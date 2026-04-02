import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class TasksService {
  constructor(private readonly prisma: PrismaService) {}

  list(tenantId: string) {
    return this.prisma.task.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" } });
  }

  create(tenantId: string, title: string, description?: string) {
    return this.prisma.task.create({
      data: { tenantId, title, description, done: false },
    });
  }

  async toggle(tenantId: string, id: string, done: boolean) {
    await this.prisma.task.updateMany({
      where: { id, tenantId },
      data: { done },
    });
    return this.prisma.task.findFirst({ where: { id, tenantId } });
  }
}
