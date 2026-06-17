import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { IsEmail, IsNumber, IsOptional, IsString, Min } from "class-validator";
import { Type } from "class-transformer";
import { TenantRequest } from "../common/tenant-context";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/roles.decorator";
import { CrmService } from "./crm.service";

class ListQueryDto {
  @IsOptional()
  @Type(() => Number)
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @Min(1)
  pageSize?: number;

  @IsOptional()
  @IsString()
  search?: string;
}

class CreateContactDto {
  @IsString()
  firstName!: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsEmail()
  email!: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  jobTitle?: string;

  @IsOptional()
  @IsString()
  companyId?: string;
}

class UpdateContactDto {
  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  jobTitle?: string;

  @IsOptional()
  @IsString()
  companyId?: string;
}

class CreateCompanyDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  industry?: string;

  @IsOptional()
  @IsString()
  website?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  annualRevenue?: number;
}

class UpdateCompanyDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  industry?: string;

  @IsOptional()
  @IsString()
  website?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  annualRevenue?: number;
}

class ListDealsQueryDto extends ListQueryDto {
  @IsOptional()
  @IsString()
  stage?: string;
}

class CreateDealDto {
  @IsString()
  name!: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  amount?: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsString()
  stage!: string;

  @IsOptional()
  @IsString()
  expectedCloseDate?: string;

  @IsOptional()
  @IsString()
  contactId?: string;

  @IsOptional()
  @IsString()
  companyId?: string;
}

class UpdateDealDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  amount?: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  stage?: string;

  @IsOptional()
  @IsString()
  expectedCloseDate?: string;

  @IsOptional()
  @IsString()
  contactId?: string;

  @IsOptional()
  @IsString()
  companyId?: string;
}

class UpdateDealStageDto {
  @IsString()
  stage!: string;
}

class ListActivitiesQueryDto extends ListQueryDto {
  @IsOptional()
  @IsString()
  contactId?: string;

  @IsOptional()
  @IsString()
  dealId?: string;
}

class CreateActivityDto {
  @IsString()
  type!: string;

  @IsString()
  content!: string;

  @IsOptional()
  @IsString()
  contactId?: string;

  @IsOptional()
  @IsString()
  dealId?: string;
}

@Controller("crm")
@UseGuards(JwtAuthGuard, RolesGuard)
export class CrmController {
  constructor(private readonly crm: CrmService) {}

  @Get("contacts")
  @Roles("owner", "admin", "member")
  listContacts(@Req() req: TenantRequest, @Query() query: ListQueryDto) {
    return this.crm.listContacts(req.tenantId, query);
  }

  @Post("contacts")
  @Roles("owner", "admin")
  createContact(@Req() req: TenantRequest, @Body() dto: CreateContactDto) {
    return this.crm.createContact(req.tenantId, dto, req.user?.email);
  }

  @Get("contacts/:id")
  @Roles("owner", "admin", "member")
  getContact(@Req() req: TenantRequest, @Param("id") id: string) {
    return this.crm.getContact(req.tenantId, id);
  }

  @Patch("contacts/:id")
  @Roles("owner", "admin")
  updateContact(@Req() req: TenantRequest, @Param("id") id: string, @Body() dto: UpdateContactDto) {
    return this.crm.updateContact(req.tenantId, id, dto, req.user?.email);
  }

  @Delete("contacts/:id")
  @Roles("owner", "admin")
  deleteContact(@Req() req: TenantRequest, @Param("id") id: string) {
    return this.crm.deleteContact(req.tenantId, id, req.user?.email);
  }

  @Get("companies")
  @Roles("owner", "admin", "member")
  listCompanies(@Req() req: TenantRequest, @Query() query: ListQueryDto) {
    return this.crm.listCompanies(req.tenantId, query);
  }

  @Post("companies")
  @Roles("owner", "admin")
  createCompany(@Req() req: TenantRequest, @Body() dto: CreateCompanyDto) {
    return this.crm.createCompany(req.tenantId, dto, req.user?.email);
  }

  @Get("companies/:id")
  @Roles("owner", "admin", "member")
  getCompany(@Req() req: TenantRequest, @Param("id") id: string) {
    return this.crm.getCompany(req.tenantId, id);
  }

  @Patch("companies/:id")
  @Roles("owner", "admin")
  updateCompany(@Req() req: TenantRequest, @Param("id") id: string, @Body() dto: UpdateCompanyDto) {
    return this.crm.updateCompany(req.tenantId, id, dto, req.user?.email);
  }

  @Delete("companies/:id")
  @Roles("owner", "admin")
  deleteCompany(@Req() req: TenantRequest, @Param("id") id: string) {
    return this.crm.deleteCompany(req.tenantId, id, req.user?.email);
  }

  @Get("deals")
  @Roles("owner", "admin", "member")
  listDeals(@Req() req: TenantRequest, @Query() query: ListDealsQueryDto) {
    return this.crm.listDeals(req.tenantId, query);
  }

  @Get("deals/:id")
  @Roles("owner", "admin", "member")
  getDeal(@Req() req: TenantRequest, @Param("id") id: string) {
    return this.crm.getDeal(req.tenantId, id);
  }

  @Post("deals")
  @Roles("owner", "admin")
  createDeal(@Req() req: TenantRequest, @Body() dto: CreateDealDto) {
    return this.crm.createDeal(req.tenantId, dto, req.user?.email);
  }

  @Patch("deals/:id")
  @Roles("owner", "admin")
  updateDeal(@Req() req: TenantRequest, @Param("id") id: string, @Body() dto: UpdateDealDto) {
    return this.crm.updateDeal(req.tenantId, id, dto, req.user?.email);
  }

  @Patch("deals/:id/stage")
  @Roles("owner", "admin")
  updateDealStage(@Req() req: TenantRequest, @Param("id") id: string, @Body() dto: UpdateDealStageDto) {
    return this.crm.updateDealStage(req.tenantId, id, dto.stage, req.user?.email);
  }

  @Delete("deals/:id")
  @Roles("owner", "admin")
  deleteDeal(@Req() req: TenantRequest, @Param("id") id: string) {
    return this.crm.deleteDeal(req.tenantId, id, req.user?.email);
  }

  @Get("activities")
  @Roles("owner", "admin", "member")
  listActivities(@Req() req: TenantRequest, @Query() query: ListActivitiesQueryDto) {
    return this.crm.listActivities(req.tenantId, query);
  }

  @Post("activities")
  @Roles("owner", "admin", "member")
  createActivity(@Req() req: TenantRequest, @Body() dto: CreateActivityDto) {
    return this.crm.createActivity(req.tenantId, {
      ...dto,
      authorId: req.user?.sub,
    }, req.user?.email);
  }
}
