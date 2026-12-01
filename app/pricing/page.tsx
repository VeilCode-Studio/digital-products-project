import Link from "next/link";
import { PlanCards } from "@/components/billing-panel";
import { MerchantFooter, MerchantNav } from "@/components/site/merchant-nav";
import { MerchantFaq } from "@/components/site/merchant-faq";
import { ToolList } from "@/components/site/merchant-intro";
import { platformFeatures } from "@/lib/platform-features";
import { ownerUser } from "@/lib/auth";
import { monaSans } from "../studio-fonts";
import "../admin-ui.css";
import "../admin/billing.css";
import "../merchant-home.css";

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
    <div id="vc-home" className={monaSans.variable}>
      <MerchantNav signedIn={signedIn} />
      <main>
        <section className="ph-section ph-pricing ph-pricing-top">
          <h1>
            Start small. <span>Make room for more.</span>
          </h1>
          <p className="ph-lead">
            14 days to try it, then a subscription to keep creating and selling.
          </p>
          <PlanCards publicPage signedIn={signedIn} growAvailable={flags.storefronts} />
          <p className="ph-note">
            Prices in USD. No free plan. 0% platform transaction fee; Stripe
            processing fees apply separately. Domain registration, renewal and
            your chosen AI assistant subscription are separate. Applicable taxes
            are shown at checkout. No automatic usage overage charges.
            Subscriptions renew automatically until cancelled.{" "}
            <Link href="/subscription-terms">Subscription terms</Link>.
          </p>
        </section>
        <section className="ph-section">
          <h2 className="ph-title">
            In your dashboard. <span>From the first day.</span>
          </h2>
          <ToolList />
        </section>
        <MerchantFaq />
      </main>
      <MerchantFooter />
    </div>
  );
}
