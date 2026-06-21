import { Module } from "@nestjs/common";
import { IngestionGatewayController } from "./ingestion.gateway.controller";
import { InngestController } from "./inngest.controller";
import { StorageService } from "../common/storage.service";
import { DedupService } from "../common/dedup.service";
import { PrismaModule } from "../prisma/prisma.module";

@Module({
  imports: [PrismaModule],
  controllers: [IngestionGatewayController, InngestController],
  providers: [StorageService, DedupService],
  exports: [StorageService, DedupService],
})
export class IngestionModule {}
