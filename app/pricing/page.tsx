import Link from "next/link";
import { PlanCards } from "@/components/billing-panel";
import { platformFeatures } from "@/lib/platform-features";
import { ownerUser } from "@/lib/auth";
import "../admin-ui.css";
import "../admin/billing.css";
export const dynamic = "force-dynamic";
export const metadata = {
  title: { absolute: "Plans for your next chapter | PodStore" },
  description:
    "Launch digital and physical products from $19 per month after a 14-day trial, with 0% platform transaction fees.",
};
export default async function Pricing() {
  const [{ flags }, signedIn] = await Promise.all([
    platformFeatures(),
    ownerUser().then(Boolean, () => false),
  ]);
  return (
    <main className="pricing-page">
      <header className="pricing-header">
        <Link href="/">
          <img src="/brand/podstore-mark.svg" alt="" />
          PodStore
        </Link>
        <Link href={signedIn ? "/admin" : "/admin/login"}>
          {signedIn ? "Dashboard ↗" : "Sign in ↗"}
        </Link>
      </header>
      <section className="pricing-intro">
        <span className="eyebrow">YOUR IDEAS. YOUR BUSINESS.</span>
        <h1>
          Start small.
          <br />
          Make room for more.
        </h1>
        <p>
          Try the platform for 14 days. Choose a subscription to continue creating and selling afterwards. No free plan.
        </p>
      </section>
      <PlanCards publicPage signedIn={signedIn} growAvailable={flags.storefronts} />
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
