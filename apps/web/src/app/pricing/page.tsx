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
  features: string[];
  badge?: string;
};

const PLAN_OPTIONS: PlanOption[] = [
  {
    tier: "starter",
    label: "Starter",
    monthlyPrice: "$19",
    summary: "For solo operators getting started with AI workflows.",
    features: ["AI recommendations", "10 invites", "10 team members"],
  },
  {
    tier: "pro",
    label: "Pro",
    monthlyPrice: "$39",
    summary: "For growing teams that need deeper analytics and plugin control.",
    features: ["Everything in Starter", "Advanced analytics", "Plugin configuration"],
    badge: "Most popular",
  },
  {
    tier: "enterprise",
    label: "Enterprise",
    monthlyPrice: "$99",
    summary: "For larger organizations with advanced operations and exports.",
    features: ["Everything in Pro", "Analytics export", "Organization member management"],
  },
];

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
      setError((checkoutError as Error).message);
      setBusyTier(null);
    }
  }

  return (
    <AuthGate>
      <div className="billing-page pricing-page" role="main">
        <header className="card pricing-header">
          <div>
            <p className="kicker">Pricing</p>
            <h1>Pick your plan</h1>
            <p>Choose Starter, Pro, or Enterprise and continue directly to Stripe checkout.</p>
          </div>
          <div className="pricing-header-meta">
            <span>Billing cadence</span>
            <strong>Monthly subscription</strong>
          </div>
        </header>

        {error ? (
          <section className="card error-card" role="alert">
            <h3>Checkout error</h3>
            <p>{error}</p>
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

                <p className="pricing-price-row">
                  <span className="plan-price">{plan.monthlyPrice}</span>
                  <span className="pricing-per">/month</span>
                </p>

                <ul className="pricing-feature-list">
                  {plan.features.map((feature) => (
                    <li key={feature}>
                      <span className="pricing-check">\u2713</span>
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
                  {isCurrentPlan ? "Current plan" : isBusy ? "Redirecting..." : `Choose ${plan.label}`}
                </button>
              </article>
            );
          })}
        </section>

        <section className="card pricing-note-card">
          <p>
            Your selected plan starts immediately in Stripe Checkout. You can manage payment methods or cancel from your billing portal anytime.
          </p>
        </section>
      </div>
    </AuthGate>
  );
}
