import Link from "next/link";

export default function CheckoutCancelPage() {
  return (
    <div className="billing-page checkout-page" role="main">
      <section className="card checkout-card">
        <p className="kicker">Checkout canceled</p>
        <h1>No changes were made</h1>
        <p>You can return to pricing and pick a plan whenever you are ready.</p>
        <div className="checkout-actions">
          <Link className="account-save-button" href="/pricing">
            Back to pricing
          </Link>
          <Link className="account-secondary-button" href="/billing">
            Return to profile
          </Link>
        </div>
      </section>
    </div>
  );
}
