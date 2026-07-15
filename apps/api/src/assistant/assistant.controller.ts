import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { IsNotEmpty, IsString, MaxLength } from "class-validator";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/roles.decorator";
import { TenantRequest } from "../common/tenant-context";
import { AssistantService } from "./assistant.service";

class ChatRequestDto {
  @IsString()
  @IsNotEmpty()
  sessionId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  message!: string;
}

@Controller("assistant")
@UseGuards(JwtAuthGuard, RolesGuard)
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Post("chat")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Roles("owner", "admin", "member")
  chat(@Req() req: TenantRequest, @Body() dto: ChatRequestDto) {
    return this.assistant.chat(req.tenantId, { sessionId: dto.sessionId, message: dto.message });
  }

  @Get("sessions")
  @Roles("owner", "admin", "member")
  sessions(@Req() req: TenantRequest) {
    return this.assistant.listSessions(req.tenantId);
  }

  @Get("sessions/:sessionId/messages")
  @Roles("owner", "admin", "member")
  sessionMessages(@Req() req: TenantRequest, @Param("sessionId") sessionId: string) {
    return this.assistant.getSessionMessages(req.tenantId, sessionId);
  }

  @Delete("sessions/:sessionId")
  @Roles("owner", "admin", "member")
  clearSession(@Req() req: TenantRequest, @Param("sessionId") sessionId: string) {
    return this.assistant.clearSession(req.tenantId, sessionId);
  }

  @Get("usage")
  @Roles("owner", "admin", "member")
  usage(@Req() req: TenantRequest) {
    return this.assistant.getDailyUsage(req.tenantId);
  }

  @Get("health")
  @Roles("owner", "admin", "member")
  health() {
    return {
      status: "ok",
      openRouterConfigured: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
      model: process.env.OPENROUTER_MODEL || "google/gemma-4-31b-it",
    };
  }
}
