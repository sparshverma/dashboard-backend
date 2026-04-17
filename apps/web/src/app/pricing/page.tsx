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

type PlanOption = {
  tier: PaidTier;
  label: string;
  monthlyPrice: string;
  summary: string;
  bestFor: string;
  features: string[];
  badge?: string;
};

type FaqItem = {
  question: string;
  answer: string;
};

const TRIAL_DAYS = 7;

const PLAN_OPTIONS: PlanOption[] = [
  {
    tier: "starter",
    label: "Starter",
    monthlyPrice: "$19",
    summary: "For solo operators getting started with AI workflows.",
    bestFor: "solo operators and early-stage teams",
    features: ["AI recommendations", "10 invites", "10 team members"],
  },
  {
    tier: "pro",
    label: "Pro",
    monthlyPrice: "$39",
    summary: "For growing teams that need deeper analytics and plugin control.",
    bestFor: "cross-functional teams scaling operations",
    features: ["Everything in Starter", "Advanced analytics", "Plugin configuration"],
    badge: "Most popular",
  },
  {
    tier: "enterprise",
    label: "Enterprise",
    monthlyPrice: "$99",
    summary: "For larger organizations with advanced operations and exports.",
    bestFor: "organizations with advanced governance needs",
    features: ["Everything in Pro", "Analytics export", "Organization member management"],
  },
];

const TRUST_POINTS = [
  "Secure billing through Stripe",
  "Cancel anytime from billing portal",
  `Every paid plan includes a ${TRIAL_DAYS}-day trial`,
] as const;

const FAQ_ITEMS: FaqItem[] = [
  {
    question: "When does my trial start?",
    answer: "Your trial starts the moment you complete Stripe checkout. You get full access to all features in your selected plan for 7 days.",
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
  const [customerEmail, setCustomerEmail] = useState<string>("");
  const [busyTier, setBusyTier] = useState<PaidTier | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadContext() {
      setError(null);
      try {
        const [statusRes, meRes] = await Promise.all([
          fetchWithAuth(`${API_BASE}/billing/status`, {}),
          fetchWithAuth(`${API_BASE}/auth/me`, {}),
        ]);

        if (statusRes.ok) {
          setStatus((await statusRes.json()) as BillingStatus);
        }

        if (meRes.ok) {
          const me = (await meRes.json()) as { email?: string };
          setCustomerEmail(me.email?.trim() || "");
        }
      } catch (loadError) {
        setError((loadError as Error).message);
      }
    }

    void loadContext();
  }, []);

  async function handleCheckout(tier: PaidTier) {
    setBusyTier(tier);
    setError(null);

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

        throw new Error(message);
      }

      const checkout = (await response.json()) as CheckoutResponse;
      if (!checkout.url) {
        throw new Error("Stripe checkout URL was not returned by the API");
      }

      window.location.assign(checkout.url);
    } catch (checkoutError) {
      setError(toFriendlyCheckoutError((checkoutError as Error).message));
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
            <p>Start with a {TRIAL_DAYS}-day trial on any paid plan and upgrade your workflow with secure Stripe checkout.</p>
          </div>
          <div className="pricing-header-side">
            <span className="pricing-trial-pill">{TRIAL_DAYS}-day free trial</span>
            <div className="pricing-header-meta" aria-label="Billing cadence">
              <span>Billing cadence</span>
              <strong>Monthly subscription</strong>
            </div>
          </div>
        </header>

        {error ? (
          <section className="card error-card pricing-error-card" role="alert">
            <h3>Checkout error</h3>
            <p>{error}</p>
            <p className="pricing-error-help">If this keeps happening, ask your admin to confirm billing configuration.</p>
          </section>
        ) : null}

        <section className="pricing-grid" aria-label="Pricing plans">
          {PLAN_OPTIONS.map((plan) => {
            const isCurrentPlan = status?.active && status.tier === plan.tier;
            const isBusy = busyTier === plan.tier;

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

                <p className="pricing-price-row">
                  <span className="plan-price">{plan.monthlyPrice}</span>
                  <span className="pricing-per">/month</span>
                </p>

                <p className="pricing-trial-note">Includes a {TRIAL_DAYS}-day free trial</p>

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
                  disabled={isCurrentPlan || busyTier !== null}
                >
                  {isCurrentPlan ? "Current plan" : isBusy ? "Redirecting to checkout..." : `Start ${TRIAL_DAYS}-day trial`}
                </button>
              </article>
            );
          })}
        </section>

        <section className="pricing-trust-grid" aria-label="Billing trust indicators">
          {TRUST_POINTS.map((point) => (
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
            {FAQ_ITEMS.map((item) => (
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
