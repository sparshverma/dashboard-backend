"use client";

import { useEffect, useState } from "react";
import { AuthGate } from "../../components/AuthGate";
import { API_BASE, fetchWithAuth } from "../../lib/auth";

type PaidTier = "starter" | "pro" | "enterprise";

type BillingStatus = {
  tier: "free" | PaidTier;
  active: boolean;
};

type CheckoutResponse = {
  id?: string;
  url?: string;
};

type BillingPlan = {
  tier: PaidTier;
  label: string;
  monthlyPriceUsd: number;
  monthlyPriceLabel: string;
  summary: string;
  bestFor: string;
  features: string[];
  badge?: string;
  limits: {
    inviteLimit: number;
    memberLimit: number;
  };
  trialDays: number;
  checkoutConfigured: boolean;
};

type PlanCatalogResponse = {
  trialDays: number;
  currency: string;
  cadence: string;
  plans: BillingPlan[];
};

type CheckoutRequestError = Error & {
  statusCode?: number;
};

type CheckoutErrorReason =
  | "plan_not_configured"
  | "missing_customer_email"
  | "missing_checkout_url"
  | "api_client_error"
  | "api_server_error"
  | "unknown";

const DEFAULT_TRIAL_DAYS = 7;

const FREE_FEATURES: string[] = [
  "5 AI assistant messages/day",
  "Up to 2 team members",
  "Basic CRM (Deals, Contacts, Companies)",
  "Sales & hiring analytics",
  "100 CRM contacts",
  "Desktop home with task list",
];

const PRICING_FEATURES_BY_TIER: Record<PaidTier, string[]> = {
  starter: [
    "Everything in Free",
    "15 AI assistant messages/day",
    "Unlimited team members",
    "5,000 CRM contacts",
    "AI recommendations",
    "Google Sheets, Slack, and Google Workspace sync",
    "1-click native integrations",
  ],
  pro: [
    "Everything in Free and Starter",
    "30 AI assistant messages/day",
    "Unlimited team members",
    "Advanced analytics",
    "Customizable dashboards",
    "AI lead scoring",
    "Workflow automation and auto-assigned tasks",
    "Hiring pipeline tracking and forecasting",
    "Real-time webhooks, no-code mapping, and plugin configurations",
    "Invoicing, subscriptions, and deal contracts",
  ],
  enterprise: [
    "Everything in Free, Starter, and Pro",
    "50 AI assistant messages/day",
    "Analytics export",
    "Manage org members",
    "Shared views, notes, and activity streams",
    "SSO, role-based access control, and audit logs",
    "Encryption, backups, and compliance-ready infrastructure",
    "Custom implementation support and dedicated support",
  ],
};

function buildTrustPoints(trialDays: number): string[] {
  return [
    "Secure billing through Stripe",
    "Cancel anytime from billing portal",
    `${trialDays}-day trial starts when your account is created`,
  ];
}

function classifyCheckoutError(message: string, statusCode?: number): CheckoutErrorReason {
  const normalized = message.toLowerCase();

  if (normalized.includes("not configured")) {
    return "plan_not_configured";
  }

  if (normalized.includes("customer email")) {
    return "missing_customer_email";
  }

  if (normalized.includes("checkout url")) {
    return "missing_checkout_url";
  }

  if (statusCode && statusCode >= 500) {
    return "api_server_error";
  }

  if (statusCode && statusCode >= 400) {
    return "api_client_error";
  }

  return "unknown";
}

function trackPricingEvent(event: string, payload: Record<string, string | number | boolean | null> = {}) {
  if (typeof window === "undefined") {
    return;
  }

  const analyticsWindow = window as Window & {
    dataLayer?: Array<Record<string, unknown>>;
  };

  if (!Array.isArray(analyticsWindow.dataLayer)) {
    analyticsWindow.dataLayer = [];
  }

  analyticsWindow.dataLayer.push({ event, ...payload });
}

function toFriendlyCheckoutError(message: string): string {
  const normalized = message.toLowerCase();

  if (normalized.includes("not configured")) {
    return "Pricing is being updated right now. Please try again shortly.";
  }

  if (normalized.includes("customer email")) {
    return "We could not detect your billing email. Refresh the page and try again.";
  }

  return message;
}

export default function PricingPage() {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [planCatalog, setPlanCatalog] = useState<PlanCatalogResponse | null>(null);
  const [customerEmail, setCustomerEmail] = useState<string>("");
  const [busyTier, setBusyTier] = useState<PaidTier | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isCatalogLoading, setIsCatalogLoading] = useState(true);
  const trialDays = planCatalog?.trialDays ?? DEFAULT_TRIAL_DAYS;
  const trustPoints = buildTrustPoints(trialDays);
  const plans = planCatalog?.plans ?? [];

  useEffect(() => {
    async function loadContext() {
      setError(null);
      setIsCatalogLoading(true);
      try {
        const [statusRes, meRes, plansRes] = await Promise.all([
          fetchWithAuth(`${API_BASE}/billing/status`, {}),
          fetchWithAuth(`${API_BASE}/auth/me`, {}),
          fetchWithAuth(`${API_BASE}/billing/plans`, {}),
        ]);

        if (statusRes.ok) {
          setStatus((await statusRes.json()) as BillingStatus);
        }

        if (meRes.ok) {
          const me = (await meRes.json()) as { email?: string };
          setCustomerEmail(me.email?.trim() || "");
        }

        if (plansRes.ok) {
          const plansBody = (await plansRes.json()) as PlanCatalogResponse;
          setPlanCatalog(plansBody);
        } else {
          trackPricingEvent("pricing_catalog_load_failed", {
            status_code: plansRes.status,
          });
          setError("Unable to load pricing plans right now. Refresh and try again.");
        }
      } catch (loadError) {
        trackPricingEvent("pricing_catalog_load_failed", {
          status_code: null,
        });
        setError((loadError as Error).message);
      } finally {
        setIsCatalogLoading(false);
      }
    }

    void loadContext();
  }, []);

  async function handleCheckout(tier: PaidTier) {
    setBusyTier(tier);
    setError(null);

    const selectedPlan = planCatalog?.plans.find((plan) => plan.tier === tier);
    trackPricingEvent("pricing_plan_selected", {
      tier,
      source: "pricing_page",
    });
    trackPricingEvent("billing_checkout_started", {
      tier,
      has_customer_email: Boolean(customerEmail),
      checkout_configured: selectedPlan?.checkoutConfigured ?? null,
    });

    if (selectedPlan && !selectedPlan.checkoutConfigured) {
      trackPricingEvent("billing_checkout_failed", {
        tier,
        reason: "plan_not_configured",
        status_code: null,
      });
      setError(toFriendlyCheckoutError("Billing checkout is not configured for this plan yet"));
      setBusyTier(null);
      return;
    }

    try {
      const returnOrigin = typeof window !== "undefined" ? window.location.origin : undefined;
      const payload = {
        tier,
        customerEmail: customerEmail || undefined,
        returnOrigin,
      };

      const response = await fetchWithAuth(`${API_BASE}/billing/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        let message = `Unable to start checkout (${response.status})`;
        try {
          const body = (await response.json()) as { message?: string | string[] };
          if (Array.isArray(body.message)) {
            message = body.message.join(", ");
          } else if (body.message) {
            message = body.message;
          }
        } catch {
          // Keep fallback message when error response is not JSON.
        }

        const checkoutError = new Error(message) as CheckoutRequestError;
        checkoutError.statusCode = response.status;
        throw checkoutError;
      }

      const checkout = (await response.json()) as CheckoutResponse;
      if (!checkout.url) {
        throw new Error("Stripe checkout URL was not returned by the API");
      }

      trackPricingEvent("billing_checkout_redirect", {
        tier,
      });
      window.location.assign(checkout.url);
    } catch (checkoutError) {
      const requestError = checkoutError as CheckoutRequestError;
      trackPricingEvent("billing_checkout_failed", {
        tier,
        reason: classifyCheckoutError(requestError.message, requestError.statusCode),
        status_code: requestError.statusCode ?? null,
      });
      setError(toFriendlyCheckoutError(requestError.message));
      setBusyTier(null);
    }
  }

  return (
    <AuthGate>
      <div className="billing-page pricing-page" role="main">
        <header className="card pricing-header pricing-hero-card">
          <div className="pricing-hero-copy">
            <p className="kicker">Pricing</p>
            <h1>Pick the right plan for your team</h1>
            <p>Your {trialDays}-day trial starts when your account is created. Pick the plan that fits your team today.</p>
          </div>
          <div className="pricing-header-side">
            <span className="pricing-trial-pill">{trialDays}-day trial on signup</span>
            <div className="pricing-header-meta" aria-label="Billing cadence">
              <span>Billing cadence</span>
              <strong>Monthly subscription</strong>
            </div>
          </div>
        </header>

        {error ? (
          <section className="card error-card pricing-error-card" role="alert" aria-live="assertive">
            <h3>Checkout error</h3>
            <p>{error}</p>
            <p className="pricing-error-help">If this keeps happening, ask your admin to confirm billing configuration.</p>
          </section>
        ) : null}

        <section className="pricing-grid" aria-label="Pricing plans">
          {/* ── Free plan (static) ── */}
          <article
            className={`card plan-card pricing-card${status?.tier === "free" ? " plan-card--active pricing-card--active" : ""}`}
            aria-label="Free plan"
          >
            <div className="pricing-card-head">
              <h2>Free</h2>
            </div>
            <p className="pricing-card-summary">Everything you need to get started, forever free.</p>
            <p className="pricing-card-audience">Best for individuals and early-stage exploration</p>
            <p className="pricing-card-capacity">Up to 2 invites and 2 members</p>
            <p className="pricing-price-row">
              <span className="plan-price">$0</span>
              <span className="pricing-per">/month</span>
            </p>
            <p className="pricing-trial-note">No credit card required</p>
            <ul className="pricing-feature-list">
              {FREE_FEATURES.map((feature) => (
                <li key={feature}>
                  <span className="pricing-check" aria-hidden="true">
                    <svg viewBox="0 0 16 16" focusable="false" aria-hidden="true">
                      <path d="M6.4 11.2 3.6 8.4l-1 1 3.8 3.8L13.4 6.2l-1-1-6 6z" />
                    </svg>
                  </span>
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
            <button
              className="account-save-button pricing-card-action"
              type="button"
              disabled
            >
              {status?.tier === "free" ? "Current plan" : "Free forever"}
            </button>
          </article>

          {isCatalogLoading ? (
            <article className="card pricing-note-card" role="status" aria-live="polite">
              <p>Loading the latest plan and trial details...</p>
            </article>
          ) : plans.length ? plans.map((plan) => {
            const isCurrentPlan = status?.active && status.tier === plan.tier;
            const isBusy = busyTier === plan.tier;
            const isFeatured = Boolean(plan.badge) || plan.tier === "pro";
            const unavailableMessageId = `${plan.tier}-checkout-unavailable-help`;
            const renderedFeatures = PRICING_FEATURES_BY_TIER[plan.tier] ?? plan.features;

            return (
              <article
                key={plan.tier}
                className={`card plan-card pricing-card ${isCurrentPlan ? "plan-card--active pricing-card--active" : ""} ${isFeatured ? "pricing-card--featured" : ""}`}
                aria-label={`${plan.label} plan`}
              >
                <div className="pricing-card-head">
                  <h2>{plan.label}</h2>
                  {plan.badge ? <span className="plan-badge">{plan.badge}</span> : null}
                </div>

                <p className="pricing-card-summary">{plan.summary}</p>
                <p className="pricing-card-audience">Best for {plan.bestFor}</p>
                <p className="pricing-card-capacity">Up to {plan.limits.inviteLimit} invites and {plan.limits.memberLimit} members</p>

                <p className="pricing-price-row">
                  <span className="plan-price">{plan.monthlyPriceLabel}</span>
                  <span className="pricing-per">/month</span>
                </p>

                <p className="pricing-trial-note">{plan.trialDays}-day trial starts at account creation</p>

                <ul className="pricing-feature-list">
                  {renderedFeatures.map((feature) => (
                    <li key={feature}>
                      <span className="pricing-check" aria-hidden="true">
                        <svg viewBox="0 0 16 16" focusable="false" aria-hidden="true">
                          <path d="M6.4 11.2 3.6 8.4l-1 1 3.8 3.8L13.4 6.2l-1-1-6 6z" />
                        </svg>
                      </span>
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>

                <button
                  className="account-save-button pricing-card-action"
                  type="button"
                  onClick={() => void handleCheckout(plan.tier)}
                  disabled={isCurrentPlan || busyTier !== null || !plan.checkoutConfigured}
                  aria-describedby={!plan.checkoutConfigured ? unavailableMessageId : undefined}
                >
                  {isCurrentPlan
                    ? "Current plan"
                    : !plan.checkoutConfigured
                      ? "Temporarily unavailable"
                      : isBusy
                        ? "Redirecting to checkout..."
                        : "Get started"}
                </button>

                {!plan.checkoutConfigured ? (
                  <p id={unavailableMessageId} className="pricing-plan-unavailable-note">
                    Checkout setup is in progress for this plan.
                  </p>
                ) : null}
              </article>
            );
          }) : (
            <article className="card pricing-note-card" role="status" aria-live="polite">
              <p>Pricing plans are currently unavailable. Refresh and try again.</p>
            </article>
          )}
        </section>

        <section className="pricing-trust-grid" aria-label="Billing trust indicators">
          {trustPoints.map((point) => (
            <article key={point} className="card pricing-trust-card">
              <p>{point}</p>
            </article>
          ))}
        </section>
      </div>
    </AuthGate>
  );
}
