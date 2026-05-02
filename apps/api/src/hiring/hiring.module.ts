import { Module } from "@nestjs/common";
import { HiringController } from "./hiring.controller";
import { HiringService } from "./hiring.service";
import { IngestionService } from "../common/ingestion.service";
import { AuditModule } from "../audit/audit.module";
import { DiagnosticsService } from "../common/diagnostics.service";

@Module({
  imports: [AuditModule],
  controllers: [HiringController],
  providers: [HiringService, IngestionService, DiagnosticsService],
})
export class HiringModule {}
