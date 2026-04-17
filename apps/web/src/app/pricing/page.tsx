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

type FaqItem = {
  question: string;
  answer: string;
};

type CheckoutErrorReason =
  | "plan_not_configured"
  | "missing_customer_email"
  | "missing_checkout_url"
  | "api_client_error"
  | "api_server_error"
  | "unknown";

const DEFAULT_TRIAL_DAYS = 7;

function buildTrustPoints(trialDays: number): string[] {
  return [
    "Secure billing through Stripe",
    "Cancel anytime from billing portal",
    `Every paid plan includes a ${trialDays}-day trial`,
  ];
}

function buildFaqItems(trialDays: number): FaqItem[] {
  return [
    {
      question: "When does my trial start?",
      answer: `Your trial starts the moment you complete Stripe checkout. You get full access to all features in your selected plan for ${trialDays} days.`,
    },
    {
      question: "Can I cancel before trial ends?",
      answer: "Yes. You can cancel at any time from the Billing area. If you cancel during the trial, no paid renewal is charged.",
    },
    {
      question: "Can I change plans later?",
      answer: "Yes. You can switch plans from your billing settings as your team grows.",
    },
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
  const faqItems = buildFaqItems(trialDays);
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
            <p>Start with a {trialDays}-day trial on any paid plan and upgrade your workflow with secure Stripe checkout.</p>
          </div>
          <div className="pricing-header-side">
            <span className="pricing-trial-pill">{trialDays}-day free trial</span>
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
          {isCatalogLoading ? (
            <article className="card pricing-note-card" role="status" aria-live="polite">
              <p>Loading the latest plan and trial details...</p>
            </article>
          ) : plans.length ? plans.map((plan) => {
            const isCurrentPlan = status?.active && status.tier === plan.tier;
            const isBusy = busyTier === plan.tier;
            const unavailableMessageId = `${plan.tier}-checkout-unavailable-help`;

            return (
              <article
                key={plan.tier}
                className={`card plan-card pricing-card ${isCurrentPlan ? "plan-card--active pricing-card--active" : ""}`}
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

                <p className="pricing-trial-note">Includes a {plan.trialDays}-day free trial</p>

                <ul className="pricing-feature-list">
                  {plan.features.map((feature) => (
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
                        : `Start ${trialDays}-day trial`}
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

        <section className="card pricing-faq-card" aria-label="Pricing FAQ">
          <div className="pricing-faq-head">
            <p className="kicker">Need clarity?</p>
            <h2>Pricing FAQ</h2>
          </div>
          <div className="pricing-faq-list">
            {faqItems.map((item) => (
              <details key={item.question} className="pricing-faq-item">
                <summary>{item.question}</summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="card pricing-note-card">
          <p>Your selected plan starts immediately in Stripe Checkout. Payment methods and cancellations are always managed from your billing portal.</p>
        </section>
      </div>
    </AuthGate>
  );
}
