import { Body, Controller, Get, Headers, HttpCode, Post, Req, UnauthorizedException, UseGuards } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { IsEmail, IsIn, IsOptional, IsString, IsUrl } from "class-validator";
import { TenantRequest } from "../common/tenant-context";
import { BillingService } from "./billing.service";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/roles.decorator";

class CheckoutDto {
  @IsIn(["starter", "pro", "enterprise"])
  tier!: "starter" | "pro" | "enterprise";

  @IsOptional()
  @IsEmail()
  customerEmail?: string;

  @IsOptional()
  @IsUrl({ require_protocol: true, require_tld: false })
  returnOrigin?: string;
}

class ChangePlanDto {
  @IsString()
  newPriceId!: string;
}

class SubscriptionSyncDto {
  @IsString()
  stripeSubscriptionId!: string;

  @IsString()
  status!: string;

  @IsString()
  plan!: string;
}

@Controller("billing")
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get("plans")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("owner", "admin", "member")
  plans() {
    return this.billing.getPlanCatalog();
  }

  @Get("status")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("owner", "admin", "member")
  status(@Req() req: TenantRequest) {
    return this.billing.getBillingStatus(req.tenantId);
  }

  @Get("entitlements")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("owner", "admin", "member")
  entitlements(@Req() req: TenantRequest) {
    return this.billing.getEntitlements(req.tenantId);
  }

  @Get("invoices")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("owner", "admin", "member")
  invoices(@Req() req: TenantRequest) {
    return this.billing.getInvoices(req.tenantId);
  }

  @Post("checkout")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("owner", "admin")
  checkout(@Req() req: TenantRequest, @Body() dto: CheckoutDto) {
    const customerEmail = dto.customerEmail ?? req.user?.email;
    return this.billing.createCheckoutSession(req.tenantId, dto.tier, customerEmail, dto.returnOrigin);
  }

  @Post("portal")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("owner", "admin")
  portal(@Req() req: TenantRequest) {
    return this.billing.createPortalSession(req.tenantId);
  }

  @Post("change-plan")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("owner", "admin")
  changePlan(@Req() req: TenantRequest, @Body() dto: ChangePlanDto) {
    return this.billing.changePlan(req.tenantId, dto.newPriceId);
  }

  @Post("cancel")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("owner", "admin")
  cancel(@Req() req: TenantRequest) {
    return this.billing.cancelSubscription(req.tenantId);
  }

  @Post("resume")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles("owner", "admin")
  resume(@Req() req: TenantRequest) {
    return this.billing.resumeSubscription(req.tenantId);
  }

  @Post("webhook")
  @HttpCode(200)
  @SkipThrottle()
  webhook(
    @Req() req: TenantRequest,
    @Headers("stripe-signature") signature: string,
    @Body() _dto: SubscriptionSyncDto,
  ) {
    if (!signature) {
      throw new UnauthorizedException("Missing Stripe signature");
    }

    const rawBody = req.rawBody;
    if (!rawBody) {
      throw new UnauthorizedException("Raw webhook body is required");
    }

    return this.billing.handleWebhook(signature, rawBody);
  }
}
