import Link from "next/link";
import { PlanCards } from "@/components/billing-panel";
import { platformFeatures } from "@/lib/platform-features";
import "../admin-ui.css";
import "../admin/billing.css";
export const dynamic = "force-dynamic";
export const metadata = {
  title: { absolute: "Plans for your next chapter | VeilCode Studio" },
  description:
    "Build for free. Launch digital and physical products from $19 per month, with 0% platform transaction fees.",
};
export default async function Pricing() {
  const { flags } = await platformFeatures();
  return (
    <main className="pricing-page">
      <header className="pricing-header">
        <Link href="/">
          <img src="/brand/podstore-mark.svg" alt="" />
          VeilCode Studio
        </Link>
        <Link href="/admin/login">Sign in ↗</Link>
      </header>
      <section className="pricing-intro">
        <span className="eyebrow">YOUR IDEAS. YOUR BUSINESS.</span>
        <h1>
          Start small.
          <br />
          Make room for more.
        </h1>
        <p>
          Build something beautiful for free. When your product and payments are
          ready, start a 14-day selling trial.
        </p>
      </section>
      <PlanCards publicPage growAvailable={flags.storefronts} />
      <p className="billing-fine-print">
        Prices in USD. 0% platform transaction fee; Stripe processing fees apply
        separately. Domain registration, renewal and your chosen AI assistant
        subscription are separate. Applicable taxes are shown at checkout. No
        automatic usage overage charges. Subscriptions renew automatically until
        cancelled. <Link href="/subscription-terms">Subscription terms</Link>.
      </p>
    </main>
  );
}
