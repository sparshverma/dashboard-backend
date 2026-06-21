import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ConfigModule } from "@nestjs/config";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { PrismaModule } from "./prisma/prisma.module";
import { TenantMiddleware } from "./common/tenant.middleware";
import { TasksModule } from "./tasks/tasks.module";
import { PluginsModule } from "./plugins/plugins.module";
import { SalesModule } from "./sales/sales.module";
import { HiringModule } from "./hiring/hiring.module";
import { BillingModule } from "./billing/billing.module";
import { AiModule } from "./ai/ai.module";
import { AuthModule } from "./auth/auth.module";
import { MonitoringModule } from "./monitoring/monitoring.module";
import { AuditModule } from "./audit/audit.module";
import { CrmModule } from "./crm/crm.module";
import { AnalyticsModule } from "./analytics/analytics.module";
import { OnboardingModule } from "./onboarding/onboarding.module";
import { HealthModule } from "./health/health.module";
import { AdminModule } from "./admin/admin.module";
import { AssistantModule } from "./assistant/assistant.module";
import { OrganizationController } from "./common/organization.controller";
import { IngestionModule } from "./ingestion/ingestion.module";
import { JwtAuthGuard } from "./common/guards/jwt-auth.guard";
import { RolesGuard } from "./common/guards/roles.guard";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 120,
      },
    ]),
    TasksModule,
    PluginsModule,
    SalesModule,
    HiringModule,
    BillingModule,
    AiModule,
    AuthModule,
    MonitoringModule,
    AuditModule,
    CrmModule,
    AnalyticsModule,
    OnboardingModule,
    HealthModule,
    AdminModule,
    AssistantModule,
    IngestionModule,
  ],
  controllers: [OrganizationController],
  providers: [
    JwtAuthGuard,
    RolesGuard,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(TenantMiddleware).forRoutes("*");
  }
}
