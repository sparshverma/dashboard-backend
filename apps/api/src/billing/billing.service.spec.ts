import { BillingService } from "./billing.service";

describe("BillingService", () => {
  const prismaMock = {
    subscription: {
      upsert: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn().mockResolvedValue(undefined),
    },
    organization: {
      findUnique: jest.fn(),
    },
    stripeWebhookEvent: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
  };
  const auditMock = {
    log: jest.fn(),
  };

  const stripeMock = {
    checkout: {
      sessions: {
        create: jest.fn().mockResolvedValue({ id: "cs_123" }),
      },
    },
    webhooks: {
      constructEvent: jest.fn().mockReturnValue({
        id: "evt_sub_updated_1",
        livemode: false,
        type: "customer.subscription.updated",
        data: {
          object: {
            id: "sub_123",
            status: "active",
            current_period_start: 1_710_000_000,
            current_period_end: 1_712_592_000,
            trial_start: null,
            trial_end: null,
            cancel_at_period_end: false,
            canceled_at: null,
            metadata: { tenantId: "tenant-a" },
            items: { data: [{ price: { id: "price_pro" } }] },
          },
        },
      }),
    },
  };

  let service: BillingService;

  beforeEach(() => {
    process.env.STRIPE_SECRET_KEY = "sk_test_123";
    process.env.STRIPE_PRICE_STARTER = "price_starter";
    process.env.STRIPE_PRICE_PRO = "price_pro";
    process.env.STRIPE_PRICE_ENTERPRISE = "price_enterprise";
    service = new BillingService(prismaMock as never, auditMock as never);
    (service as unknown as Record<string, unknown>).stripe = stripeMock;

    prismaMock.subscription.findUnique.mockResolvedValue(null);
    prismaMock.organization.findUnique.mockResolvedValue({
      createdAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
    });
    prismaMock.stripeWebhookEvent.findUnique.mockResolvedValue(null);
    prismaMock.stripeWebhookEvent.create.mockResolvedValue({ id: "wbe_1" });
    prismaMock.stripeWebhookEvent.update.mockResolvedValue({ id: "wbe_1" });
  });

  afterEach(() => {
    jest.clearAllMocks();
    delete process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_PRICE_STARTER;
    delete process.env.STRIPE_PRICE_PRO;
    delete process.env.STRIPE_PRICE_ENTERPRISE;
  });

  it("creates checkout session", async () => {
    const result = await service.createCheckoutSession("tenant-a", "pro", "owner@example.com");
    const checkoutPayload = stripeMock.checkout.sessions.create.mock.calls[0]?.[0];

    expect(checkoutPayload).toEqual(
      expect.objectContaining({
        line_items: [{ price: "price_pro", quantity: 1 }],
        customer_email: "owner@example.com",
        client_reference_id: "tenant-a",
      }),
    );
    expect(checkoutPayload.subscription_data).toEqual(
      expect.objectContaining({ metadata: { tenantId: "tenant-a", tier: "pro" } }),
    );
    expect(checkoutPayload.subscription_data).not.toHaveProperty("trial_period_days");
    expect(result.id).toBe("cs_123");
  });

  it("allows premium feature access during account trial without paid subscription", async () => {
    prismaMock.organization.findUnique.mockResolvedValueOnce({
      createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
    });

    await expect(service.ensureFeatureAccess("tenant-a", "ai.recommendations")).resolves.toBeUndefined();
  });

  it("blocks premium features after account trial when no paid subscription is active", async () => {
    prismaMock.organization.findUnique.mockResolvedValueOnce({
      createdAt: new Date(Date.now() - 9 * 24 * 60 * 60 * 1000),
    });

    await expect(service.ensureFeatureAccess("tenant-a", "ai.recommendations")).rejects.toThrow(
      "Premium features require an active paid plan after your 7-day account trial",
    );
  });

  it("returns backend plan catalog metadata", () => {
    const catalog = service.getPlanCatalog();

    expect(catalog).toEqual(
      expect.objectContaining({
        trialDays: 7,
        currency: "USD",
        cadence: "month",
      }),
    );
    expect(catalog.plans).toHaveLength(3);
    expect(catalog.plans).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tier: "pro",
          monthlyPriceLabel: "$39",
          trialDays: 7,
          checkoutConfigured: true,
          limits: { inviteLimit: 25, memberLimit: 25 },
        }),
      ]),
    );
  });

  it("marks plan catalog entries as not configured when Stripe price env is missing", () => {
    delete process.env.STRIPE_PRICE_ENTERPRISE;

    const catalog = service.getPlanCatalog();
    const enterprisePlan = catalog.plans.find((plan) => plan.tier === "enterprise");

    expect(enterprisePlan?.checkoutConfigured).toBe(false);
  });

  it("syncs subscription changes from webhook", async () => {
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_123";

    const result = await service.handleWebhook("sig", Buffer.from("{}"));

    expect(stripeMock.webhooks.constructEvent).toHaveBeenCalled();
    expect(prismaMock.stripeWebhookEvent.create).toHaveBeenCalledWith({
      data: {
        stripeEventId: "evt_sub_updated_1",
        type: "customer.subscription.updated",
        livemode: false,
        tenantId: "tenant-a",
        status: "processing",
      },
    });
    expect(prismaMock.subscription.upsert).toHaveBeenCalledWith({
      where: { tenantId: "tenant-a" },
      create: {
        tenantId: "tenant-a",
        stripeSubscriptionId: "sub_123",
        status: "active",
        plan: "price_pro",
        currentPeriodStart: new Date(1_710_000_000 * 1000),
        currentPeriodEnd: new Date(1_712_592_000 * 1000),
        trialStart: null,
        trialEnd: null,
        cancelAtPeriodEnd: false,
        canceledAt: null,
      },
      update: {
        stripeSubscriptionId: "sub_123",
        status: "active",
        plan: "price_pro",
        currentPeriodStart: new Date(1_710_000_000 * 1000),
        currentPeriodEnd: new Date(1_712_592_000 * 1000),
        trialStart: null,
        trialEnd: null,
        cancelAtPeriodEnd: false,
        canceledAt: null,
      },
    });
    expect(prismaMock.stripeWebhookEvent.update).toHaveBeenCalledWith({
      where: { stripeEventId: "evt_sub_updated_1" },
      data: {
        status: "processed",
        processedAt: expect.any(Date),
        errorMessage: null,
      },
    });
    expect(auditMock.log).toHaveBeenCalled();
    expect(result).toEqual({ received: true });
  });

  it("returns duplicate marker for already processed Stripe events", async () => {
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_123";
    prismaMock.stripeWebhookEvent.findUnique.mockResolvedValueOnce({ id: "wbe_1", status: "processed" });

    const result = await service.handleWebhook("sig", Buffer.from("{}"));

    expect(prismaMock.stripeWebhookEvent.create).not.toHaveBeenCalled();
    expect(prismaMock.subscription.upsert).not.toHaveBeenCalled();
    expect(result).toEqual({ received: true, duplicate: true });
  });
});
