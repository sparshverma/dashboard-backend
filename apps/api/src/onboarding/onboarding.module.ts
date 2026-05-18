import { Module } from "@nestjs/common";
import { AnalyticsModule } from "../analytics/analytics.module";
import { MailService } from "../common/mail.service";
import { OnboardingController } from "./onboarding.controller";
import { OnboardingProvisioningService } from "./onboarding-provisioning.service";
import { OnboardingService } from "./onboarding.service";

@Module({
  imports: [AnalyticsModule],
  controllers: [OnboardingController],
  providers: [OnboardingService, OnboardingProvisioningService, MailService],
})
export class OnboardingModule {}
