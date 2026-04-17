import Link from "next/link";

export default function CheckoutSuccessPage() {
  return (
    <div className="billing-page checkout-page" role="main">
      <section className="card checkout-card">
        <p className="kicker">Checkout complete</p>
        <h1>Your subscription is active</h1>
        <p>Your plan has been updated successfully. Billing status and entitlements will sync in your profile shortly.</p>
        <div className="checkout-actions">
          <Link className="account-save-button" href="/billing">
            Go to profile
          </Link>
          <Link className="account-secondary-button" href="/pricing">
            Compare plans again
          </Link>
        </div>
      </section>
    </div>
  );
}
