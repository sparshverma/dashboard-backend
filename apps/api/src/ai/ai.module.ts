import { Module } from "@nestjs/common";
import { AiController } from "./ai.controller";
import { AiService } from "./ai.service";
import { BillingModule } from "../billing/billing.module";
import { PrismaModule } from "../prisma/prisma.module";

@Module({
  imports: [BillingModule, PrismaModule],
  controllers: [AiController],
  providers: [AiService],
  exports: [AiService],
})
export class AiModule {}
