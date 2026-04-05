import { Body, Controller, Get, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { IsIn, IsObject, IsString } from "class-validator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/roles.decorator";
import { TenantRequest } from "../common/tenant-context";
import { OnboardingService } from "./onboarding.service";

class StartOnboardingDto {
  @IsString()
  @IsIn(["sales", "hiring", "both"])
  pluginScope!: "sales" | "hiring" | "both";
}

class SaveStepDto {
  @IsString()
  stepKey!: string;

  @IsObject()
  payload!: Record<string, unknown>;
}

@Controller("onboarding")
@UseGuards(JwtAuthGuard, RolesGuard)
export class OnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  @Get("status")
  @Roles("owner", "admin", "member")
  status(@Req() req: TenantRequest) {
    return this.onboarding.getStatus(req.tenantId);
  }

  @Post("start")
  @Roles("owner", "admin", "member")
  start(@Req() req: TenantRequest, @Body() dto: StartOnboardingDto) {
    return this.onboarding.start(req.tenantId, dto.pluginScope);
  }

  @Patch("step")
  @Roles("owner", "admin", "member")
  saveStep(@Req() req: TenantRequest, @Body() dto: SaveStepDto) {
    return this.onboarding.saveStep(req.tenantId, dto.stepKey, dto.payload);
  }

  @Post("complete")
  @Roles("owner", "admin", "member")
  complete(@Req() req: TenantRequest) {
    return this.onboarding.complete(req.tenantId);
  }
}
