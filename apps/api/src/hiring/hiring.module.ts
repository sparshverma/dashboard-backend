import { Module } from "@nestjs/common";
import { HiringController } from "./hiring.controller";
import { HiringService } from "./hiring.service";
import { IngestionService } from "../common/ingestion.service";
import { AuditModule } from "../audit/audit.module";

@Module({
  imports: [AuditModule],
  controllers: [HiringController],
  providers: [HiringService, IngestionService],
})
export class HiringModule {}
