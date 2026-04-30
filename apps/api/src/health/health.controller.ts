import { Controller, Get, UseGuards } from "@nestjs/common";
import { AiService } from "../ai/ai.service";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/roles.decorator";

/**
 * Operational health endpoints. Helps verify whether the deployed Azure
 * container is serving the expected commit and whether the OpenAI integration
 * is actually configured at runtime.
 *
 * /api/health/version is intentionally public so deployment scripts and
 * external monitoring can hit it without bearer tokens.
 *
 * /api/health/ai is gated to owner/admin so it does not leak configuration to
 * member users.
 */
@Controller("health")
export class HealthController {
  constructor(private readonly ai: AiService) {}

  @Get("version")
  version() {
    return {
      commit: process.env.GIT_COMMIT_SHA || process.env.SOURCE_VERSION || "unknown",
      branch: process.env.GIT_BRANCH || "unknown",
      builtAt: process.env.BUILD_TIMESTAMP || null,
      env: process.env.NODE_ENV || "development",
      uptimeSeconds: Math.round(process.uptime()),
      now: new Date().toISOString(),
    };
  }

  @Get("ai")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("owner", "admin")
  ai_() {
    return {
      openAiConfigured: this.ai.isOpenAiConfigured,
      model: this.ai.openAiModelName,
      baseUrl: (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""),
      timeoutMs: Number(process.env.OPENAI_ANALYSIS_TIMEOUT_MS || 12000),
    };
  }
}
