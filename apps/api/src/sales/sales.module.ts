import { Module } from "@nestjs/common";
import { SalesController } from "./sales.controller";
import { SalesService } from "./sales.service";
import { IngestionService } from "../common/ingestion.service";
import { AuditModule } from "../audit/audit.module";

@Module({
  imports: [AuditModule],
  controllers: [SalesController],
  providers: [SalesService, IngestionService],
})
export class SalesModule {}
