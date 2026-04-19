import { BadRequestException, ForbiddenException, Injectable, InternalServerErrorException, Logger } from "@nestjs/common";
import Stripe from "stripe";
import { PrismaService } from "../prisma/prisma.service";
import { AuditService } from "../audit/audit.service";

type SubscriptionLifecycle = {
  status: string;
  plan: string;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  trialStart: Date | null;
  trialEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: Date | null;
};

type FeatureKey =
  | "ai.recommendations"
  | "analytics.advanced"
  | "analytics.export"
  | "plugins.configure"
  | "organization.members.manage";

type PlanTier = "free" | "starter" | "pro" | "enterprise";
type CheckoutTier = Exclude<PlanTier, "free">;

type PlanCatalogEntry = {
  tier: CheckoutTier;
  label: string;
  monthlyPriceUsd: number;
  monthlyPriceLabel: string;
  summary: string;
  bestFor: string;
  features: string[];
  badge?: string;
  limits: { inviteLimit: number; memberLimit: number };
  trialDays: number;
  checkoutConfigured: boolean;
};

type PlanCatalogResponse = {
  trialDays: number;
  currency: "USD";
  cadence: "month";
  plans: PlanCatalogEntry[];
};

const CHECKOUT_PRICE_ENV_BY_TIER: Record<CheckoutTier, "STRIPE_PRICE_STARTER" | "STRIPE_PRICE_PRO" | "STRIPE_PRICE_ENTERPRISE"> = {
  starter: "STRIPE_PRICE_STARTER",
  pro: "STRIPE_PRICE_PRO",
  enterprise: "STRIPE_PRICE_ENTERPRISE",
};

const ACCOUNT_TRIAL_DAYS = 7;

const TRUSTED_CHECKOUT_ORIGIN_PATTERNS = [
  /^https:\/\/([a-z0-9-]+\.)*zitboard\.dev$/i,
  /^https:\/\/([a-z0-9-]+\.)*zitboard\.com$/i,
  /^https:\/\/[a-z0-9-]+\.vercel\.app$/i,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i,
] as const;

const PLAN_ENTITLEMENTS: Record<PlanTier, FeatureKey[]> = {
  free: [],
  starter: ["ai.recommendations"],
  pro: ["ai.recommendations", "analytics.advanced", "plugins.configure"],
  enterprise: [
    "ai.recommendations",
    "analytics.advanced",
    "analytics.export",
    "plugins.configure",
    "organization.members.manage",
  ],
};

const PLAN_LIMITS: Record<PlanTier, { inviteLimit: number; memberLimit: number }> = {
  free: { inviteLimit: 5, memberLimit: 5 },
  starter: { inviteLimit: 10, memberLimit: 10 },
  pro: { inviteLimit: 25, memberLimit: 25 },
  enterprise: { inviteLimit: 100, memberLimit: 100 },
};

const CHECKOUT_PLAN_DISPLAY: Record<
  CheckoutTier,
  Omit<PlanCatalogEntry, "tier" | "limits" | "trialDays" | "checkoutConfigured">
> = {
  starter: {
    label: "Starter",
    monthlyPriceUsd: 19,
    monthlyPriceLabel: "$19",
    summary: "For solo operators getting started with AI workflows.",
    bestFor: "solo operators and early-stage teams",
    features: ["AI recommendations", "10 invites", "10 team members"],
  },
  pro: {
    label: "Pro",
    monthlyPriceUsd: 39,
    monthlyPriceLabel: "$39",
    summary: "For growing teams that need deeper analytics and plugin control.",
    bestFor: "cross-functional teams scaling operations",
    features: ["Everything in Starter", "Advanced analytics", "Plugin configuration"],
    badge: "Most popular",
  },
  enterprise: {
    label: "Enterprise",
    monthlyPriceUsd: 99,
    monthlyPriceLabel: "$99",
    summary: "For larger organizations with advanced operations and exports.",
    bestFor: "organizations with advanced governance needs",
    features: ["Everything in Pro", "Analytics export", "Organization member management"],
  },
};

@Injectable()
export class BillingService {
  private readonly stripe: Stripe | null;
  private readonly logger = new Logger(BillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {
    const stripeSecretKey = process.env.STRIPE_SECRET_KEY?.trim();
    this.stripe = stripeSecretKey
      ? new Stripe(stripeSecretKey, { apiVersion: "2026-03-25.dahlia" })
      : null;

    if (!this.stripe) {
      this.logger.warn("STRIPE_SECRET_KEY is missing; checkout and billing portal operations are disabled");
    }
  }

  private requireStripeClient(): Stripe {
    if (!this.stripe) {
      throw new InternalServerErrorException("Billing checkout is not configured for this environment yet");
    }

    return this.stripe;
  }

  private resolveCheckoutPriceId(tier: CheckoutTier): string {
    const envKey = CHECKOUT_PRICE_ENV_BY_TIER[tier];
    const priceId = process.env[envKey];

    if (!priceId) {
      this.logger.error(`Missing ${envKey} for checkout tier '${tier}'`);
      throw new InternalServerErrorException("Billing checkout is not configured for this plan yet");
    }

    return priceId;
  }

  private resolveCheckoutReturnOrigin(origin?: string): string {
    const candidate = origin?.trim();
    if (candidate) {
      const isTrusted = TRUSTED_CHECKOUT_ORIGIN_PATTERNS.some((pattern) => pattern.test(candidate));
      if (isTrusted) {
        return candidate;
      }
      this.logger.warn(`Rejected untrusted checkout return origin '${candidate}'`);
    }

    return process.env.FRONTEND_URL || "https://zitboard.vercel.app";
  }

  createCheckoutSession(tenantId: string, tier: CheckoutTier, customerEmail?: string, returnOrigin?: string) {
    const normalizedEmail = customerEmail?.trim();
    if (!normalizedEmail) {
      throw new BadRequestException("A customer email is required to create checkout");
    }

    const frontendUrl = this.resolveCheckoutReturnOrigin(returnOrigin);
    const priceId = this.resolveCheckoutPriceId(tier);
    const stripe = this.requireStripeClient();

    return stripe.checkout.sessions.create({
      mode: "subscription",
      client_reference_id: tenantId,
      line_items: [{ price: priceId, quantity: 1 }],
      customer_email: normalizedEmail,
      subscription_data: {
        metadata: { tenantId, tier },
      },
      success_url: `${frontendUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${frontendUrl}/checkout/cancel`,
      metadata: { tenantId, tier, priceId },
    });
  }

  async createPortalSession(tenantId: string) {
    const stripe = this.requireStripeClient();

    const sub = await this.prisma.subscription.findUnique({
      where: { tenantId },
      select: { stripeCustomerId: true },
    });
    if (!sub?.stripeCustomerId) {
      throw new ForbiddenException("No Stripe customer linked to this tenant");
    }
    return stripe.billingPortal.sessions.create({
      customer: sub.stripeCustomerId,
      return_url: `${process.env.FRONTEND_URL || "https://zitboard.vercel.app"}/billing`,
    });
  }

  async changePlan(tenantId: string, newPriceId: string) {
    const stripe = this.requireStripeClient();

    const sub = await this.prisma.subscription.findUnique({
      where: { tenantId },
      select: { stripeSubscriptionId: true },
    });
    if (!sub) {
      throw new ForbiddenException("No active subscription found");
    }
    const stripeSub = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId);
    const itemId = stripeSub.items.data[0]?.id;
    if (!itemId) {
      throw new ForbiddenException("No subscription item found");
    }
    const updated = await stripe.subscriptions.update(sub.stripeSubscriptionId, {
      items: [{ id: itemId, price: newPriceId }],
      proration_behavior: "create_prorations",
    });
    await this.syncSubscription(tenantId, updated.id, this.toLifecycle(updated));
    await this.audit.log({
      tenantId,
      action: "billing.plan.changed",
      resource: "subscription",
      outcome: "success",
      details: `newPriceId=${newPriceId}`,
    });
    return { ok: true, newPlan: newPriceId };
  }

  async cancelSubscription(tenantId: string) {
    const stripe = this.requireStripeClient();

    const sub = await this.prisma.subscription.findUnique({
      where: { tenantId },
      select: { stripeSubscriptionId: true },
    });
    if (!sub) {
      throw new ForbiddenException("No active subscription found");
    }
    const updated = await stripe.subscriptions.update(sub.stripeSubscriptionId, {
      cancel_at_period_end: true,
    });
    await this.syncSubscription(tenantId, updated.id, this.toLifecycle(updated));
    await this.audit.log({
      tenantId,
      action: "billing.subscription.cancel_scheduled",
      resource: "subscription",
      outcome: "success",
    });
    return { ok: true, cancelAtPeriodEnd: true };
  }

  async resumeSubscription(tenantId: string) {
    const stripe = this.requireStripeClient();

    const sub = await this.prisma.subscription.findUnique({
      where: { tenantId },
      select: { stripeSubscriptionId: true },
    });
    if (!sub) {
      throw new ForbiddenException("No active subscription found");
    }
    const updated = await stripe.subscriptions.update(sub.stripeSubscriptionId, {
      cancel_at_period_end: false,
    });
    await this.syncSubscription(tenantId, updated.id, this.toLifecycle(updated));
    return { ok: true, cancelAtPeriodEnd: false };
  }

  async getInvoices(tenantId: string) {
    return this.prisma.invoice.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
      take: 25,
    });
  }

  private resolvePlanTier(planId: string | null | undefined): PlanTier {
    if (!planId || planId === "unknown") {
      return "free";
    }

    const starterPrice = process.env.STRIPE_PRICE_STARTER;
    const proPrice = process.env.STRIPE_PRICE_PRO;
    const enterprisePrice = process.env.STRIPE_PRICE_ENTERPRISE;

    if (starterPrice && planId === starterPrice) {
      return "starter";
    }
    if (proPrice && planId === proPrice) {
      return "pro";
    }
    if (enterprisePrice && planId === enterprisePrice) {
      return "enterprise";
    }

    const normalized = planId.toLowerCase();
    if (normalized.includes("enterprise")) {
      return "enterprise";
    }
    if (normalized.includes("pro")) {
      return "pro";
    }
    if (normalized.includes("starter") || normalized.includes("basic")) {
      return "starter";
    }
    return "free";
  }

  private isActiveSubscriptionStatus(status: string): boolean {
    return ["trialing", "active", "past_due"].includes(status);
  }

  async getBillingStatus(tenantId: string) {
    const subscription = await this.prisma.subscription.findUnique({
      where: { tenantId },
      select: {
        stripeSubscriptionId: true,
        status: true,
        plan: true,
        currentPeriodStart: true,
        currentPeriodEnd: true,
        trialStart: true,
        trialEnd: true,
        cancelAtPeriodEnd: true,
        canceledAt: true,
        dunningStatus: true,
        dunningStartedAt: true,
        lastInvoiceStatus: true,
      },
    });

    if (!subscription) {
      return {
        tier: "free" as PlanTier,
        active: false,
        status: "none",
      };
    }

    return {
      ...subscription,
      tier: this.resolvePlanTier(subscription.plan),
      active: this.isActiveSubscriptionStatus(subscription.status),
    };
  }

  async getEntitlements(tenantId: string) {
    const status = await this.getBillingStatus(tenantId);
    const tier = status.tier;
    const features = PLAN_ENTITLEMENTS[tier];
    const limits = PLAN_LIMITS[tier];

    return {
      tier,
      active: status.active,
      features,
      ...limits,
    };
  }

  private async isAccountTrialActive(tenantId: string): Promise<boolean> {
    const organization = await this.prisma.organization.findUnique({
      where: { tenantId },
      select: { createdAt: true },
    });

    if (!organization) {
      return false;
    }

    const trialEnd = new Date(organization.createdAt.getTime() + ACCOUNT_TRIAL_DAYS * 24 * 60 * 60 * 1000);
    return trialEnd.getTime() > Date.now();
  }

  getPlanCatalog(): PlanCatalogResponse {
    const plans: PlanCatalogEntry[] = ["starter", "pro", "enterprise"].map((tier) => {
      const priceEnvKey = CHECKOUT_PRICE_ENV_BY_TIER[tier];
      const display = CHECKOUT_PLAN_DISPLAY[tier];

      return {
        tier,
        ...display,
        limits: { ...PLAN_LIMITS[tier] },
        trialDays: ACCOUNT_TRIAL_DAYS,
        checkoutConfigured: Boolean(this.stripe && process.env[priceEnvKey]),
      };
    });

    return {
      trialDays: ACCOUNT_TRIAL_DAYS,
      currency: "USD",
      cadence: "month",
      plans,
    };
  }

  async ensureFeatureAccess(tenantId: string, feature: FeatureKey) {
    const entitlements = await this.getEntitlements(tenantId);
    if (entitlements.active && entitlements.features.includes(feature)) {
      return;
    }

    if (entitlements.active && !entitlements.features.includes(feature)) {
      throw new ForbiddenException(`Feature '${feature}' is not available on plan '${entitlements.tier}'`);
    }

    const hasTrialAccess = await this.isAccountTrialActive(tenantId);
    if (hasTrialAccess) {
      return;
    }

    throw new ForbiddenException(
      `Premium features require an active paid plan after your ${ACCOUNT_TRIAL_DAYS}-day account trial`,
    );
  }

  private toDateFromEpoch(value: number | null | undefined): Date | null {
    if (!value) {
      return null;
    }
    return new Date(value * 1000);
  }

  private toLifecycle(subscription: any): SubscriptionLifecycle {
    return {
      status: subscription.status,
      plan: subscription.items.data[0]?.price?.id || "unknown",
      currentPeriodStart: this.toDateFromEpoch(subscription.current_period_start),
      currentPeriodEnd: this.toDateFromEpoch(subscription.current_period_end),
      trialStart: this.toDateFromEpoch(subscription.trial_start),
      trialEnd: this.toDateFromEpoch(subscription.trial_end),
      cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
      canceledAt: this.toDateFromEpoch(subscription.canceled_at),
    };
  }

  async syncSubscription(tenantId: string, stripeSubscriptionId: string, lifecycle: SubscriptionLifecycle) {
    await this.prisma.subscription.upsert({
      where: { tenantId },
      create: {
        tenantId,
        stripeSubscriptionId,
        status: lifecycle.status,
        plan: lifecycle.plan,
        currentPeriodStart: lifecycle.currentPeriodStart,
        currentPeriodEnd: lifecycle.currentPeriodEnd,
        trialStart: lifecycle.trialStart,
        trialEnd: lifecycle.trialEnd,
        cancelAtPeriodEnd: lifecycle.cancelAtPeriodEnd,
        canceledAt: lifecycle.canceledAt,
      },
      update: {
        stripeSubscriptionId,
        status: lifecycle.status,
        plan: lifecycle.plan,
        currentPeriodStart: lifecycle.currentPeriodStart,
        currentPeriodEnd: lifecycle.currentPeriodEnd,
        trialStart: lifecycle.trialStart,
        trialEnd: lifecycle.trialEnd,
        cancelAtPeriodEnd: lifecycle.cancelAtPeriodEnd,
        canceledAt: lifecycle.canceledAt,
      },
    });

    await this.audit.log({
      tenantId,
      action: "billing.subscription.sync",
      resource: "subscription",
      outcome: "success",
      details: `status=${lifecycle.status}, plan=${lifecycle.plan}`,
    });

    return { ok: true };
  }

  private async inferTenantId(subscription: Stripe.Subscription): Promise<string | null> {
    if (subscription.metadata?.tenantId) {
      return subscription.metadata.tenantId;
    }

    const existing = await this.prisma.subscription.findUnique({
      where: { stripeSubscriptionId: subscription.id },
      select: { tenantId: true },
    });

    return existing?.tenantId ?? null;
  }

  private async inferTenantIdFromInvoice(invoice: any): Promise<string | null> {
    if (invoice.metadata?.tenantId) {
      return invoice.metadata.tenantId;
    }
    const subId = typeof invoice.subscription === "string" ? invoice.subscription : invoice.subscription?.id;
    if (subId) {
      const existing = await this.prisma.subscription.findUnique({
        where: { stripeSubscriptionId: subId },
        select: { tenantId: true },
      });
      return existing?.tenantId ?? null;
    }
    return null;
  }

  private async processSubscriptionEvent(event: Stripe.Event) {
    const subscription = event.data.object as Stripe.Subscription;
    const tenantId = await this.inferTenantId(subscription);

    if (!tenantId) {
      return;
    }

    // Update customer ID if available
    const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer?.id;
    if (customerId) {
      await this.prisma.subscription.updateMany({
        where: { tenantId },
        data: { stripeCustomerId: customerId },
      });
    }

    await this.syncSubscription(tenantId, subscription.id, this.toLifecycle(subscription));

    // Detect dunning: if status transitions to past_due
    if (subscription.status === "past_due") {
      await this.prisma.subscription.update({
        where: { tenantId },
        data: {
          dunningStatus: "past_due",
          dunningStartedAt: new Date(),
        },
      });
      await this.audit.log({
        tenantId,
        action: "billing.dunning.started",
        resource: "subscription",
        outcome: "failure",
        details: `Subscription ${subscription.id} entered dunning (past_due)`,
      });
    } else if (subscription.status === "unpaid") {
      await this.prisma.subscription.update({
        where: { tenantId },
        data: { dunningStatus: "unpaid" },
      });
    } else if (subscription.status === "active") {
      // Clear dunning on recovery
      await this.prisma.subscription.update({
        where: { tenantId },
        data: { dunningStatus: null, dunningStartedAt: null },
      });
    }
  }

  private async processInvoiceEvent(event: Stripe.Event) {
    const invoice = event.data.object as Stripe.Invoice;
    const tenantId = await this.inferTenantIdFromInvoice(invoice);
    if (!tenantId) {
      return;
    }

    const stripeInvoice = invoice as any;
    const subId = typeof stripeInvoice.subscription === "string" ? stripeInvoice.subscription : stripeInvoice.subscription?.id;
    const sub = subId
      ? await this.prisma.subscription.findUnique({ where: { stripeSubscriptionId: subId }, select: { id: true } })
      : null;

    await this.prisma.invoice.upsert({
      where: { stripeInvoiceId: stripeInvoice.id },
      create: {
        tenantId,
        stripeInvoiceId: stripeInvoice.id,
        subscriptionId: sub?.id ?? null,
        status: stripeInvoice.status ?? "draft",
        amountDue: stripeInvoice.amount_due ?? 0,
        amountPaid: stripeInvoice.amount_paid ?? 0,
        currency: stripeInvoice.currency ?? "usd",
        invoiceUrl: stripeInvoice.hosted_invoice_url ?? null,
        invoicePdf: stripeInvoice.invoice_pdf ?? null,
        periodStart: this.toDateFromEpoch(stripeInvoice.period_start),
        periodEnd: this.toDateFromEpoch(stripeInvoice.period_end),
      },
      update: {
        status: stripeInvoice.status ?? "draft",
        amountDue: stripeInvoice.amount_due ?? 0,
        amountPaid: stripeInvoice.amount_paid ?? 0,
        invoiceUrl: stripeInvoice.hosted_invoice_url ?? null,
        invoicePdf: stripeInvoice.invoice_pdf ?? null,
      },
    });

    // Update last invoice status on subscription
    await this.prisma.subscription.updateMany({
      where: { tenantId },
      data: { lastInvoiceStatus: invoice.status ?? "draft" },
    });

    if (invoice.status === "open" || (invoice.status as string) === "past_due") {
      await this.audit.log({
        tenantId,
        action: "billing.invoice.payment_needed",
        resource: "invoice",
        outcome: "failure",
        details: `Invoice ${invoice.id} status: ${invoice.status}`,
      });
    }
  }

  async handleWebhook(signature: string, rawBody: Buffer) {
    const stripe = this.requireStripeClient();

    const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!endpointSecret) {
      throw new Error("STRIPE_WEBHOOK_SECRET is not configured");
    }

    const event = stripe.webhooks.constructEvent(rawBody, signature, endpointSecret);

    const existingEvent = await this.prisma.stripeWebhookEvent.findUnique({
      where: { stripeEventId: event.id },
      select: { id: true, status: true },
    });

    if (existingEvent?.status === "processed") {
      return { received: true, duplicate: true };
    }

    const eventTenantId =
      (event.data.object as Stripe.Subscription).metadata?.tenantId ??
      (event.data.object as { metadata?: { tenantId?: string } }).metadata?.tenantId ??
      null;

    if (!existingEvent) {
      await this.prisma.stripeWebhookEvent.create({
        data: {
          stripeEventId: event.id,
          type: event.type,
          livemode: event.livemode,
          tenantId: eventTenantId,
          status: "processing",
        },
      });
    }

    try {
      if (
        event.type === "customer.subscription.created" ||
        event.type === "customer.subscription.updated" ||
        event.type === "customer.subscription.deleted" ||
        event.type === "customer.subscription.trial_will_end" ||
        event.type === "customer.subscription.paused" ||
        event.type === "customer.subscription.resumed"
      ) {
        await this.processSubscriptionEvent(event);
      }

      if (
        event.type === "invoice.created" ||
        event.type === "invoice.paid" ||
        event.type === "invoice.payment_failed" ||
        event.type === "invoice.finalized" ||
        event.type === "invoice.upcoming"
      ) {
        await this.processInvoiceEvent(event);
      }

      await this.prisma.stripeWebhookEvent.update({
        where: { stripeEventId: event.id },
        data: {
          status: "processed",
          processedAt: new Date(),
          errorMessage: null,
        },
      });
    } catch (error) {
      await this.prisma.stripeWebhookEvent.update({
        where: { stripeEventId: event.id },
        data: {
          status: "failed",
          errorMessage: error instanceof Error ? error.message : "Unknown webhook processing error",
        },
      });
      throw error;
    }

    return { received: true };
  }
}

