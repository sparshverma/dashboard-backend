import { Body, Controller, Get, Param, Post, Req, UseGuards } from "@nestjs/common";
import { IsArray, IsNumber, IsOptional, IsString } from "class-validator";
import { TenantRequest } from "../common/tenant-context";
import { AiService } from "./ai.service";
import { BillingService } from "../billing/billing.service";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/roles.decorator";

class TrainDto {
  @IsString()
  dataType!: "leads" | "applicants";

  @IsArray()
  features!: number[][];

  @IsArray()
  labels!: number[];

  @IsOptional()
  @IsArray()
  featureNames?: string[];
}

@Controller("ai")
@UseGuards(JwtAuthGuard, RolesGuard)
export class AiController {
  constructor(
    private readonly ai: AiService,
    private readonly billing: BillingService,
  ) {}

  @Get("recommendations")
  @Roles("owner", "admin", "member")
  async recommendations(@Req() req: TenantRequest) {
    await this.billing.ensureFeatureAccess(req.tenantId, "ai.recommendations");
    return this.ai.recommend(req.tenantId);
  }

  @Post("train")
  @Roles("owner", "admin")
  async train(@Req() req: TenantRequest, @Body() dto: TrainDto) {
    await this.billing.ensureFeatureAccess(req.tenantId, "ai.recommendations");
    return this.ai.train(req.tenantId, dto.dataType, dto.features, dto.labels, dto.featureNames);
  }

  @Get("models/:dataType")
  @Roles("owner", "admin", "member")
  async modelInfo(@Req() req: TenantRequest, @Param("dataType") dataType: "leads" | "applicants") {
    return this.ai.getModelInfo(req.tenantId, dataType);
  }

  @Post("models/:dataType/rollback")
  @Roles("owner", "admin")
  async rollback(@Req() req: TenantRequest, @Param("dataType") dataType: "leads" | "applicants") {
    return this.ai.rollbackModel(req.tenantId, dataType);
  }
}
