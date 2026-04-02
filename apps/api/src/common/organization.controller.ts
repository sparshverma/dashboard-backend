import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { IsEmail, IsOptional, IsString } from "class-validator";
import { PrismaService } from "../prisma/prisma.service";
import { TenantRequest } from "../common/tenant-context";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/roles.decorator";
import { AuditService } from "../audit/audit.service";

class InviteMemberDto {
  @IsEmail()
  email!: string;

  @IsString()
  fullName!: string;

  @IsString()
  role!: "admin" | "member";
}

class UpdateMemberDto {
  @IsOptional()
  @IsString()
  role?: "admin" | "member";
}

class UpdateOrgDto {
  @IsOptional()
  @IsString()
  name?: string;
}

@Controller("organization")
@UseGuards(JwtAuthGuard, RolesGuard)
export class OrganizationController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @Roles("owner", "admin", "member")
  async getOrg(@Req() req: TenantRequest) {
    const org = await this.prisma.organization.findUnique({
      where: { tenantId: req.tenantId },
      include: { memberships: { include: { user: true } } },
    });
    if (!org) {
      return { tenantId: req.tenantId, name: "Default Organization", members: [] };
    }
    return {
      id: org.id,
      tenantId: org.tenantId,
      name: org.name,
      createdAt: org.createdAt,
      members: org.memberships.map((m) => ({
        id: m.id,
        userId: m.userId,
        email: m.user.email,
        fullName: m.user.fullName,
        role: m.role,
      })),
    };
  }

  @Patch()
  @Roles("owner", "admin")
  async updateOrg(@Req() req: TenantRequest, @Body() dto: UpdateOrgDto) {
    if (dto.name) {
      await this.prisma.organization.updateMany({
        where: { tenantId: req.tenantId },
        data: { name: dto.name },
      });
    }
    await this.audit.log({
      tenantId: req.tenantId,
      actorEmail: req.user?.email,
      action: "organization.updated",
      resource: "organization",
      outcome: "success",
    });
    return { ok: true };
  }

  @Get("members")
  @Roles("owner", "admin", "member")
  async listMembers(@Req() req: TenantRequest) {
    const org = await this.prisma.organization.findUnique({
      where: { tenantId: req.tenantId },
      select: { id: true },
    });
    if (!org) return [];

    const memberships = await this.prisma.membership.findMany({
      where: { organizationId: org.id },
      include: { user: true },
    });

    return memberships.map((m) => ({
      id: m.id,
      userId: m.userId,
      email: m.user.email,
      fullName: m.user.fullName,
      role: m.role,
    }));
  }

  @Post("members")
  @Roles("owner", "admin")
  async inviteMember(@Req() req: TenantRequest, @Body() dto: InviteMemberDto) {
    const org = await this.prisma.organization.findUnique({
      where: { tenantId: req.tenantId },
      select: { id: true },
    });
    if (!org) {
      return { error: "Organization not found" };
    }

    // Upsert user
    let user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (!user) {
      user = await this.prisma.user.create({
        data: { email: dto.email, fullName: dto.fullName },
      });
    }

    // Create membership if not exists
    const existing = await this.prisma.membership.findUnique({
      where: { userId_organizationId: { userId: user.id, organizationId: org.id } },
    });
    if (existing) {
      return { error: "User is already a member" };
    }

    const membership = await this.prisma.membership.create({
      data: { userId: user.id, organizationId: org.id, role: dto.role },
    });

    await this.audit.log({
      tenantId: req.tenantId,
      actorEmail: req.user?.email,
      action: "organization.member.invited",
      resource: "membership",
      outcome: "success",
      details: `email=${dto.email} role=${dto.role}`,
    });

    return { id: membership.id, email: dto.email, role: dto.role };
  }

  @Patch("members/:membershipId")
  @Roles("owner", "admin")
  async updateMember(
    @Req() req: TenantRequest,
    @Param("membershipId") membershipId: string,
    @Body() dto: UpdateMemberDto,
  ) {
    if (dto.role) {
      await this.prisma.membership.update({
        where: { id: membershipId },
        data: { role: dto.role },
      });
    }

    await this.audit.log({
      tenantId: req.tenantId,
      actorEmail: req.user?.email,
      action: "organization.member.updated",
      resource: "membership",
      outcome: "success",
      details: `membershipId=${membershipId} role=${dto.role}`,
    });

    return { ok: true };
  }

  @Delete("members/:membershipId")
  @Roles("owner", "admin")
  async removeMember(@Req() req: TenantRequest, @Param("membershipId") membershipId: string) {
    await this.prisma.membership.delete({ where: { id: membershipId } });

    await this.audit.log({
      tenantId: req.tenantId,
      actorEmail: req.user?.email,
      action: "organization.member.removed",
      resource: "membership",
      outcome: "success",
      details: `membershipId=${membershipId}`,
    });

    return { ok: true };
  }
}
