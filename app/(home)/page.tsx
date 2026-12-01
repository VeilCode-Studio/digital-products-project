import { Suspense } from "react";
import type { Metadata } from "next";
import { MerchantIntro } from "@/components/site/merchant-intro";
import { MerchantFooter, MerchantNav } from "@/components/site/merchant-nav";
import { MerchantFaq } from "@/components/site/merchant-faq";
import { NavSlot, ShopSection, StartLink } from "@/components/site/merchant-data";
import { monaSans } from "../studio-fonts";
import "../studio.css";
import "../admin-ui.css";
import "../admin/billing.css";
import "../merchant-home.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: { absolute: "PodStore | Sell what you make" },
  description:
    "Create digital and physical product pages, customize your look and connect Stripe. Try PodStore for 14 days.",
  alternates: { canonical: "/" },
};

const STEPS = ["Add your first product", "Make it look like yours", "Connect Stripe"];

// Nothing here waits for data: the hero and copy are sent first, and each Suspense part follows.
export default function Home() {
  return (
    <div id="vc-home" className={monaSans.variable}>
      <Suspense fallback={<MerchantNav />}>
        <NavSlot />
      </Suspense>
      <main>
        <MerchantIntro />
        <MerchantFaq />
        <Suspense fallback={null}>
          <ShopSection />
        </Suspense>
        <section className="ph-section">
          <div className="ph-start">
            <div>
              <h2 className="ph-title">Open your store on PodStore.</h2>
              <Suspense fallback={null}>
                <StartLink />
              </Suspense>
            </div>
            <ol>
              {STEPS.map((step, i) => (
                <li key={step}>
                  <span>{String(i + 1).padStart(2, "0")}</span>
                  {step}
                </li>
              ))}
            </ol>
          </div>
        </section>
      </main>
      <MerchantFooter />
    </div>
  );
}
