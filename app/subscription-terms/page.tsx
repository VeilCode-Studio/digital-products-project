import Link from "next/link";
import "../admin-ui.css";
import "../admin/billing.css";
import { SUPPORT_EMAIL } from "@/lib/platform-email";
export const metadata = {
  title: { absolute: "Workspace subscription terms | PodStore" },
};
export default function SubscriptionTerms() {
  return (
    <main className="pricing-page">
      <header className="pricing-header">
        <Link href="/pricing">PodStore</Link>
        <Link href="/admin/billing">Your billing ↗</Link>
      </header>
      <article className="subscription-terms">
        <p className="eyebrow">UPDATED 1 DECEMBER 2026</p>
        <h1>Workspace subscription terms</h1>
        <p>
          These terms describe paid access to the PodStore merchant
          application. Purchases from individual merchants and the studio’s
          digital-product shop have their own terms.
        </p>
        <h2>Your plan and payments</h2>
        <p>
          There is no free plan. Each workspace receives one 14-day trial from creation. Launch costs US$19 per month or US$190 per year. Grow,
          when available, costs US$39 per month or US$390 per year. The amount,
          currency, billing interval, discount and any applicable tax are shown
          before you confirm in Stripe Checkout. Your chosen subscription renews
          automatically until cancelled.
        </p>
        <h2>Your selling trial</h2>
        <p>
          Your trial begins when your workspace is created. Choosing a subscription does not restart the clock. Stripe may round a short remaining trial up to whole days. Checkout shows the exact date and amount of your first payment; it does not start another 14-day trial. Stripe Checkout collects your payment details and
          shows the date and amount of the first charge. Cancel before the trial
          ends to avoid that charge. Creating another checkout does not reset an
          existing or completed trial.
        </p>
        <h2>Founding subscriptions</h2>
        <p>
          Subject to availability, the first 50 founding Launch subscriptions
          can receive a US$4 monthly discount for the first year of that
          subscription, including any trial period. The resulting price is US$15
          per month while the discount applies, then US$19 per month. The offer
          applies to monthly Launch billing only and is confirmed in Stripe
          Checkout. Uncompleted reservations can expire; cancelling and starting
          a new subscription does not restart a previously used founding offer.
        </p>
        <h2>Changes and cancellation</h2>
        <p>
          Manage your payment method, invoices, available plan changes and
          cancellation through Plans &amp; billing in the application. Stripe
          shows any immediate charge or adjustment before you confirm a plan
          change. Downgrades may be scheduled for the end of your current
          billing period. Cancellation normally takes effect at the end of the
          current trial or paid period, without another renewal.
        </p>
        <h2>When selling access ends</h2>
        <p>
          A free workspace, expired trial, cancelled subscription, failed
          subscription payment or payment-risk hold can prevent publishing and
          new customer checkouts. Your login, saved work, billing, exports and existing paid-order handling remain available; creation, editing and publishing require an active subscription after the trial.
          Existing paid-order delivery, downloads, refunds and fulfilment
          continue. Payment sessions created before a change may still finish,
          and those paid orders continue to be handled. Globally paused or
          unavailable features are not unlocked by buying a plan.
        </p>
        <h2>Separate services and costs</h2>
        <p>
          We charge no platform transaction fee on merchant sales. Stripe’s
          payment-processing fees are separate. Domain registration and renewal
          and your chosen AI assistant subscription are separate purchases. This
          release does not automatically bill usage overages. Published usage
          allowances or additional paid services will be shown before you agree
          to them.
        </p>
        <h2>Questions and refunds</h2>
        <p>
          For subscription support or a refund request, contact{" "}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
          Include your workspace and invoice reference, without sending card
          details. Refund requests are reviewed individually. These terms do not
          limit any rights you have under applicable consumer law.
        </p>
        <p>
          <Link href="/terms">Terms of service ↗</Link>{" "}
          <Link href="/privacy">Privacy policy ↗</Link>
        </p>
      </article>
    </main>
  );
}
