import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { AuditModule } from "../audit/audit.module";
import { MailService } from "../common/mail.service";

@Module({
  imports: [AuditModule],
  controllers: [AuthController],
  providers: [AuthService, MailService],
})
export class AuthModule {}
