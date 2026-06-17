import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";

type ListParams = {
  page?: number;
  pageSize?: number;
  search?: string;
};

@Injectable()
export class CrmService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async assertContactTenant(tenantId: string, id: string) {
    const existing = await this.prisma.crmContact.findFirst({ where: { id, tenantId }, select: { id: true } });
    if (!existing) throw new NotFoundException("Contact not found");
  }

  private async assertCompanyTenant(tenantId: string, id: string) {
    const existing = await this.prisma.crmCompany.findFirst({ where: { id, tenantId }, select: { id: true } });
    if (!existing) throw new NotFoundException("Company not found");
  }

  private async assertDealTenant(tenantId: string, id: string) {
    const existing = await this.prisma.crmDeal.findFirst({ where: { id, tenantId }, select: { id: true } });
    if (!existing) throw new NotFoundException("Deal not found");
  }

  private getPagination(page = 1, pageSize = 20) {
    const safePage = Number.isFinite(page) ? Math.max(1, Math.floor(page)) : 1;
    const safePageSize = Number.isFinite(pageSize) ? Math.min(100, Math.max(1, Math.floor(pageSize))) : 20;
    return {
      skip: (safePage - 1) * safePageSize,
      take: safePageSize,
      page: safePage,
      pageSize: safePageSize,
    };
  }

  async listContacts(tenantId: string, params: ListParams) {
    const { skip, take, page, pageSize } = this.getPagination(params.page, params.pageSize);
    const where = {
      tenantId,
      ...(params.search
        ? {
            OR: [
              { firstName: { contains: params.search, mode: "insensitive" as const } },
              { lastName: { contains: params.search, mode: "insensitive" as const } },
              { email: { contains: params.search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.crmContact.findMany({ where, skip, take, orderBy: { createdAt: "desc" }, include: { company: true } }),
      this.prisma.crmContact.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async getContact(tenantId: string, id: string) {
    const contact = await this.prisma.crmContact.findFirst({
      where: { id, tenantId },
      include: {
        company: true,
        activities: { orderBy: { createdAt: "desc" } },
        deals: { include: { company: true, contact: true }, orderBy: { createdAt: "desc" } },
      },
    });

    if (!contact) throw new NotFoundException("Contact not found");
    return contact;
  }

  async createContact(tenantId: string, data: {
    firstName: string;
    lastName?: string;
    email: string;
    phone?: string;
    jobTitle?: string;
    companyId?: string;
  }, actorEmail?: string) {
    const contact = await this.prisma.crmContact.create({ data: { ...data, tenantId } });
    await this.audit.log({
      tenantId,
      actorEmail,
      action: "crm.contact.created",
      resource: "contact",
      outcome: "success",
      details: `email=${contact.email} firstName=${contact.firstName}`,
    });
    return contact;
  }

  async updateContact(tenantId: string, id: string, data: {
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    jobTitle?: string;
    companyId?: string | null;
  }, actorEmail?: string) {
    await this.assertContactTenant(tenantId, id);
    const updated = await this.prisma.crmContact.update({ where: { id }, data });
    await this.audit.log({
      tenantId,
      actorEmail,
      action: "crm.contact.updated",
      resource: "contact",
      outcome: "success",
      details: `id=${id}`,
    });
    return updated;
  }

  async deleteContact(tenantId: string, id: string, actorEmail?: string) {
    await this.assertContactTenant(tenantId, id);
    const deleted = await this.prisma.crmContact.delete({ where: { id } });
    await this.audit.log({
      tenantId,
      actorEmail,
      action: "crm.contact.deleted",
      resource: "contact",
      outcome: "success",
      details: `id=${id} email=${deleted.email}`,
    });
    return deleted;
  }

  async listCompanies(tenantId: string, params: ListParams) {
    const { skip, take, page, pageSize } = this.getPagination(params.page, params.pageSize);
    const where = {
      tenantId,
      ...(params.search
        ? {
            OR: [
              { name: { contains: params.search, mode: "insensitive" as const } },
              { industry: { contains: params.search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.crmCompany.findMany({ where, skip, take, orderBy: { createdAt: "desc" } }),
      this.prisma.crmCompany.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async getCompany(tenantId: string, id: string) {
    const company = await this.prisma.crmCompany.findFirst({
      where: { id, tenantId },
      include: {
        contacts: { orderBy: { createdAt: "desc" } },
        deals: { include: { contact: true, company: true }, orderBy: { createdAt: "desc" } },
      },
    });

    if (!company) throw new NotFoundException("Company not found");
    return company;
  }

  async createCompany(tenantId: string, data: {
    name: string;
    industry?: string;
    website?: string;
    annualRevenue?: number;
  }, actorEmail?: string) {
    const company = await this.prisma.crmCompany.create({ data: { ...data, tenantId } });
    await this.audit.log({
      tenantId,
      actorEmail,
      action: "crm.company.created",
      resource: "company",
      outcome: "success",
      details: `name=${company.name}`,
    });
    return company;
  }

  async updateCompany(tenantId: string, id: string, data: {
    name?: string;
    industry?: string;
    website?: string;
    annualRevenue?: number;
  }, actorEmail?: string) {
    await this.assertCompanyTenant(tenantId, id);
    const updated = await this.prisma.crmCompany.update({ where: { id }, data });
    await this.audit.log({
      tenantId,
      actorEmail,
      action: "crm.company.updated",
      resource: "company",
      outcome: "success",
      details: `id=${id}`,
    });
    return updated;
  }

  async deleteCompany(tenantId: string, id: string, actorEmail?: string) {
    await this.assertCompanyTenant(tenantId, id);
    const deleted = await this.prisma.crmCompany.delete({ where: { id } });
    await this.audit.log({
      tenantId,
      actorEmail,
      action: "crm.company.deleted",
      resource: "company",
      outcome: "success",
      details: `id=${id} name=${deleted.name}`,
    });
    return deleted;
  }

  async listDeals(tenantId: string, params: ListParams & { stage?: string }) {
    const { skip, take, page, pageSize } = this.getPagination(params.page, params.pageSize);
    const where = {
      tenantId,
      ...(params.stage ? { stage: params.stage } : {}),
      ...(params.search
        ? { name: { contains: params.search, mode: "insensitive" as const } }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.crmDeal.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: { contact: true, company: true },
      }),
      this.prisma.crmDeal.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async getDeal(tenantId: string, id: string) {
    const deal = await this.prisma.crmDeal.findFirst({
      where: { id, tenantId },
      include: { contact: true, company: true, activities: { orderBy: { createdAt: "desc" } } },
    });
    if (!deal) throw new NotFoundException("Deal not found");
    return deal;
  }

  async createDeal(tenantId: string, data: {
    name: string;
    amount?: number;
    currency?: string;
    stage: string;
    expectedCloseDate?: string;
    contactId?: string;
    companyId?: string;
  }, actorEmail?: string) {
    const deal = await this.prisma.crmDeal.create({
      data: {
        tenantId,
        name: data.name,
        amount: data.amount ?? 0,
        currency: data.currency ?? "usd",
        stage: data.stage,
        expectedCloseDate: data.expectedCloseDate ? new Date(data.expectedCloseDate) : undefined,
        contactId: data.contactId,
        companyId: data.companyId,
      },
    });
    await this.audit.log({
      tenantId,
      actorEmail,
      action: "crm.deal.created",
      resource: "deal",
      outcome: "success",
      details: `id=${deal.id} name=${deal.name}`,
    });
    return deal;
  }

  async updateDeal(tenantId: string, id: string, data: {
    name?: string;
    amount?: number;
    currency?: string;
    stage?: string;
    expectedCloseDate?: string | null;
    contactId?: string | null;
    companyId?: string | null;
  }, actorEmail?: string) {
    await this.assertDealTenant(tenantId, id);
    const updated = await this.prisma.crmDeal.update({
      where: { id },
      data: {
        ...data,
        expectedCloseDate:
          data.expectedCloseDate === undefined
            ? undefined
            : data.expectedCloseDate === null
              ? null
              : new Date(data.expectedCloseDate),
      },
    });
    await this.audit.log({
      tenantId,
      actorEmail,
      action: "crm.deal.updated",
      resource: "deal",
      outcome: "success",
      details: `id=${id}`,
    });
    return updated;
  }

  async updateDealStage(tenantId: string, id: string, stage: string, actorEmail?: string) {
    await this.assertDealTenant(tenantId, id);
    const updated = await this.prisma.crmDeal.update({ where: { id }, data: { stage } });
    await this.audit.log({
      tenantId,
      actorEmail,
      action: "crm.deal.stage_updated",
      resource: "deal",
      outcome: "success",
      details: `id=${id} stage=${stage}`,
    });
    return updated;
  }

  async deleteDeal(tenantId: string, id: string, actorEmail?: string) {
    await this.assertDealTenant(tenantId, id);
    const deleted = await this.prisma.crmDeal.delete({ where: { id } });
    await this.audit.log({
      tenantId,
      actorEmail,
      action: "crm.deal.deleted",
      resource: "deal",
      outcome: "success",
      details: `id=${id} name=${deleted.name}`,
    });
    return deleted;
  }

  async listActivities(
    tenantId: string,
    params: ListParams & { contactId?: string; dealId?: string },
  ) {
    const { skip, take, page, pageSize } = this.getPagination(params.page, params.pageSize);
    const where = {
      tenantId,
      ...(params.contactId ? { contactId: params.contactId } : {}),
      ...(params.dealId ? { dealId: params.dealId } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.crmActivity.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        include: { contact: true, deal: true },
      }),
      this.prisma.crmActivity.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async createActivity(
    tenantId: string,
    data: { type: string; content: string; authorId?: string; contactId?: string; dealId?: string },
    actorEmail?: string,
  ) {
    const activity = await this.prisma.crmActivity.create({ data: { ...data, tenantId } });
    await this.audit.log({
      tenantId,
      actorEmail,
      action: "crm.activity.created",
      resource: "activity",
      outcome: "success",
      details: `id=${activity.id} type=${activity.type} contactId=${activity.contactId || "none"} dealId=${activity.dealId || "none"}`,
    });
    return activity;
  }
}
