"use client";

import { useEffect, useState } from "react";
import { AuthGate } from "../../components/AuthGate";
import { fetchWithAuth } from "../../lib/auth";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
const TENANT = process.env.NEXT_PUBLIC_DEFAULT_TENANT || "demo-tenant";

type BillingStatus = {
  tier: "free" | "starter" | "pro" | "enterprise";
  active: boolean;
  status: string;
  stripeSubscriptionId?: string;
  plan?: string;
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  trialStart?: string | null;
  trialEnd?: string | null;
  cancelAtPeriodEnd?: boolean;
  canceledAt?: string | null;
  dunningStatus?: string | null;
  dunningStartedAt?: string | null;
  lastInvoiceStatus?: string | null;
};

type BillingEntitlements = {
  tier: "free" | "starter" | "pro" | "enterprise";
  active: boolean;
  features: string[];
};

type Invoice = {
  id: string;
  stripeInvoiceId: string;
  status: string;
  amountDue: number;
  amountPaid: number;
  currency: string;
  invoiceUrl?: string | null;
  invoicePdf?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  createdAt: string;
};

const PLAN_OPTIONS = [
  { tier: "free", label: "Free", price: "$0/mo", features: ["Basic dashboard access"] },
  { tier: "starter", label: "Starter", price: "$29/mo", features: ["AI Recommendations"] },
  { tier: "pro", label: "Pro", price: "$99/mo", features: ["AI Recommendations", "Advanced Analytics", "Plugin Config"] },
  { tier: "enterprise", label: "Enterprise", price: "$299/mo", features: ["All features", "Member management", "CSV/PDF export"] },
];

export default function BillingPage() {
  return (
    <AuthGate>
      <BillingWorkspace />
    </AuthGate>
  );
}

function BillingWorkspace() {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [entitlements, setEntitlements] = useState<BillingEntitlements | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [statusRes, entitlementsRes, invoicesRes] = await Promise.all([
        fetchWithAuth(`${API_BASE}/billing/status`, {}, TENANT),
        fetchWithAuth(`${API_BASE}/billing/entitlements`, {}, TENANT),
        fetchWithAuth(`${API_BASE}/billing/invoices`, {}, TENANT),
      ]);

      if (!statusRes.ok || !entitlementsRes.ok) {
        throw new Error("Unable to load billing details");
      }

      setStatus((await statusRes.json()) as BillingStatus);
      setEntitlements((await entitlementsRes.json()) as BillingEntitlements);
      if (invoicesRes.ok) {
        setInvoices((await invoicesRes.json()) as Invoice[]);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleCancel() {
    setActionBusy(true);
    try {
      await fetchWithAuth(`${API_BASE}/billing/cancel`, { method: "POST" }, TENANT);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleResume() {
    setActionBusy(true);
    try {
      await fetchWithAuth(`${API_BASE}/billing/resume`, { method: "POST" }, TENANT);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setActionBusy(false);
    }
  }

  async function handlePortal() {
    setActionBusy(true);
    try {
      const res = await fetchWithAuth(`${API_BASE}/billing/portal`, { method: "POST" }, TENANT);
      if (res.ok) {
        const data = (await res.json()) as { url: string };
        window.open(data.url, "_blank");
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setActionBusy(false);
    }
  }

  if (loading) {
    return (
      <main className="dashboard-root" role="main" aria-busy="true">
        <div className="loading-skeleton" aria-label="Loading billing workspace">
          <div className="skeleton-block" style={{ height: "120px" }} />
          <div className="skeleton-row">
            <div className="skeleton-block" style={{ height: "80px" }} />
            <div className="skeleton-block" style={{ height: "80px" }} />
            <div className="skeleton-block" style={{ height: "80px" }} />
          </div>
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="dashboard-root" role="alert">
        <section className="card error-card">
          <h2>Billing Error</h2>
          <p>{error}</p>
          <button onClick={() => void load()}>Retry</button>
        </section>
      </main>
    );
  }

  return (
    <main className="dashboard-root" role="main">
      <header className="hero">
        <p className="kicker">Billing</p>
        <h1>Plans, Invoices &amp; Subscription Health</h1>
        <p>Track your active plan, lifecycle state, and enabled capabilities for this tenant.</p>
      </header>

      {/* Metrics */}
      <section className="metrics-grid" aria-label="Billing metrics">
        <article className="card metric-card">
          <h3>Plan Tier</h3>
          <strong>{status?.tier ?? "free"}</strong>
        </article>
        <article className="card metric-card">
          <h3>Subscription State</h3>
          <strong>{status?.status ?? "none"}</strong>
        </article>
        <article className="card metric-card">
          <h3>Entitled Features</h3>
          <strong>{entitlements?.features.length ?? 0}</strong>
        </article>
      </section>

      {/* Dunning Alert */}
      {status?.dunningStatus && (
        <section className="card error-card" role="alert" aria-label="Payment issue">
          <h3>⚠ Payment Issue</h3>
          <p>
            Your subscription is in <strong>{status.dunningStatus}</strong> state
            {status.dunningStartedAt ? ` since ${new Date(status.dunningStartedAt).toLocaleDateString()}` : ""}.
            Please update your payment method to avoid service interruption.
          </p>
          <button onClick={handlePortal} disabled={actionBusy}>Manage Payment Method</button>
        </section>
      )}

      {/* Current Status */}
      <section className="insight-grid" aria-label="Subscription details">
        <article className="card">
          <h3>Current Status</h3>
          <dl className="billing-grid">
            <dt>Active</dt>
            <dd>{status?.active ? "Yes" : "No"}</dd>
            <dt>Stripe Subscription</dt>
            <dd>{status?.stripeSubscriptionId || "Not linked"}</dd>
            <dt>Plan ID</dt>
            <dd>{status?.plan || "N/A"}</dd>
            <dt>Current Period End</dt>
            <dd>{status?.currentPeriodEnd ? new Date(status.currentPeriodEnd).toLocaleString() : "N/A"}</dd>
            <dt>Trial End</dt>
            <dd>{status?.trialEnd ? new Date(status.trialEnd).toLocaleString() : "N/A"}</dd>
            <dt>Cancel At Period End</dt>
            <dd>{status?.cancelAtPeriodEnd ? "Yes" : "No"}</dd>
            <dt>Last Invoice Status</dt>
            <dd>{status?.lastInvoiceStatus ?? "N/A"}</dd>
          </dl>
          <div style={{ marginTop: "0.75rem", display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            {status?.cancelAtPeriodEnd ? (
              <button onClick={handleResume} disabled={actionBusy}>Resume Subscription</button>
            ) : status?.active ? (
              <button onClick={handleCancel} disabled={actionBusy} style={{ background: "var(--warn)" }}>
                Cancel at Period End
              </button>
            ) : null}
            <button onClick={handlePortal} disabled={actionBusy}>Stripe Customer Portal</button>
          </div>
        </article>

        <article className="card">
          <h3>Plan Entitlements</h3>
          {(entitlements?.features ?? []).length === 0 ? (
            <p className="empty-state">No features enabled on current plan.</p>
          ) : (
            <ul aria-label="Entitled features">
              {(entitlements?.features ?? []).map((feature) => (
                <li key={feature}>{feature}</li>
              ))}
            </ul>
          )}
        </article>
      </section>

      {/* Plans */}
      <section aria-label="Available plans">
        <h2 style={{ margin: "0.5rem 0" }}>Available Plans</h2>
        <div className="metrics-grid">
          {PLAN_OPTIONS.map((plan) => (
            <article
              key={plan.tier}
              className={`card plan-card ${plan.tier === status?.tier ? "plan-card--active" : ""}`}
            >
              <h3>{plan.label}</h3>
              <strong className="plan-price">{plan.price}</strong>
              <ul>
                {plan.features.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
              {plan.tier === status?.tier ? (
                <span className="plan-badge">Current Plan</span>
              ) : null}
            </article>
          ))}
        </div>
      </section>

      {/* Invoices */}
      <section aria-label="Invoice history">
        <h2 style={{ margin: "0.5rem 0" }}>Invoice History</h2>
        {invoices.length === 0 ? (
          <article className="card">
            <p className="empty-state">No invoices found. Invoices will appear here once your subscription generates them.</p>
          </article>
        ) : (
          <article className="card">
            <table className="invoice-table" role="table" aria-label="Invoices">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Status</th>
                  <th scope="col">Amount Due</th>
                  <th scope="col">Amount Paid</th>
                  <th scope="col">Period</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td>{new Date(inv.createdAt).toLocaleDateString()}</td>
                    <td>
                      <span className={`invoice-status invoice-status--${inv.status}`}>{inv.status}</span>
                    </td>
                    <td>{(inv.amountDue / 100).toFixed(2)} {inv.currency.toUpperCase()}</td>
                    <td>{(inv.amountPaid / 100).toFixed(2)} {inv.currency.toUpperCase()}</td>
                    <td>
                      {inv.periodStart ? new Date(inv.periodStart).toLocaleDateString() : "—"}
                      {" – "}
                      {inv.periodEnd ? new Date(inv.periodEnd).toLocaleDateString() : "—"}
                    </td>
                    <td>
                      {inv.invoiceUrl && <a href={inv.invoiceUrl} target="_blank" rel="noopener noreferrer">View</a>}
                      {inv.invoicePdf && (
                        <>
                          {inv.invoiceUrl ? " | " : ""}
                          <a href={inv.invoicePdf} target="_blank" rel="noopener noreferrer">PDF</a>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </article>
        )}
      </section>
    </main>
  );
}
