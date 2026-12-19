import { Suspense } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  BarChart3,
  Globe,
  Mail,
  PackageCheck,
  Percent,
  Star,
  TrendingUp,
} from "lucide-react";
import { MerchantHero } from "./merchant-hero";
import { HERO_CLIPS } from "@/lib/hero-clips";
import { AssistantSection, HeroActions, PricingPlans } from "./merchant-data";
import { LandingMockup } from "./landing-mockup";
import type { LandingTheme } from "@/lib/landing-theme-options";

const SELL = [
  {
    src: "/home/hands-template.png",
    alt: "Hands ticking off a printed planning template beside a laptop",
    title: "Digital downloads",
    body: "Templates, guides and files, delivered by email once the order is paid.",
  },
  {
    src: "/videos/hero-0.jpg",
    alt: "Hands sealing a cardboard parcel with paper tape",
    title: "Physical products",
    body: "A dedicated product page with variants, shipping settings and order tracking.",
  },
  {
    src: "/home/freelancer.png",
    alt: "A woman in a blue shirt working through a checklist at her desk",
    title: "Your own business",
    body: "Your name, your prices and your own Stripe account behind every sale.",
  },
];

const TOOLS = [
  { Icon: PackageCheck, title: "Orders", body: "Paid orders, fulfilment, tracking and refunds in one list." },
  { Icon: Percent, title: "Discount codes", body: "Run an offer with a code your buyers enter at checkout." },
  { Icon: Star, title: "Reviews", body: "Ask buyers what they thought and choose what appears." },
  { Icon: Mail, title: "Email list", body: "Collect subscribers and export them whenever you like." },
  { Icon: BarChart3, title: "Analytics", body: "Follow visits and sales, and export the numbers." },
  { Icon: TrendingUp, title: "Margins", body: "Record supplier costs and see what each sale leaves you." },
];

export function ToolList() {
  return (
    <ul className="ph-tools">
      {TOOLS.map(({ Icon, title, body }) => (
        <li key={title}>
          <Icon size={22} aria-hidden="true" />
          <h3>{title}</h3>
          <p>{body}</p>
        </li>
      ))}
    </ul>
  );
}

export function MerchantIntro({ theme = "classic" }: { theme?: LandingTheme }) {
  const studio = theme !== "classic";
  return (
    <>
      <section className={studio ? "ph-hero ph-hero-split" : "ph-hero"}>
        {!studio && <MerchantHero clips={HERO_CLIPS} />}
        <div className="ph-hero-copy">
          {studio && <span className="ph-hero-eyebrow">Digital downloads + physical products</span>}
          <h1>
            Sell what
            <br />
            <span className="ph-grad">you make.</span>
          </h1>
          <p>
            Digital downloads and physical products, pages that look like you,
            and payments to your own Stripe account.
          </p>
          <div className="ph-actions">
            <Suspense fallback={null}>
              <HeroActions />
            </Suspense>
          </div>
        </div>
        {studio && <LandingMockup />}
      </section>

      <section id="sell" className="ph-section">
        <h2 className="ph-title">
          Sell it your way.
          <span> Something you download, something you ship, or both.</span>
        </h2>
        <ul className="ph-sell">
          {SELL.map((item) => (
            <li key={item.title}>
              <div className="ph-sell-image">
                <Image src={item.src} alt={item.alt} fill sizes="(max-width: 900px) 92vw, 420px" />
              </div>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <Suspense fallback={null}>
        <AssistantSection />
      </Suspense>

      <section className="ph-section">
        <h2 className="ph-title">
          Look like yourself.
          <span> From the first colour to the address bar.</span>
        </h2>
        <ul className="ph-looks">
          <li>
            <div className="ph-stage" aria-hidden="true">
              <div className="ph-swatches">
                <i />
                <i />
                <i />
                <i />
              </div>
              <b className="ph-type">Aa</b>
            </div>
            <h3>Pick a style, then change it</h3>
            <p>Colours, typography and layout, previewed before you publish.</p>
          </li>
          <li>
            <div className="ph-stage" aria-hidden="true">
              <div className="ph-card">
                <span>Weekly planner</span>
                <strong>$18</strong>
                <em>Buy now</em>
              </div>
            </div>
            <h3>Checkout on your Stripe</h3>
            <p>Customers pay your account. PodStore takes no transaction fee.</p>
          </li>
          <li>
            <div className="ph-stage" aria-hidden="true">
              <div className="ph-address">
                <Globe size={16} />
                yourname.com
              </div>
            </div>
            <h3>Bring your own address</h3>
            <p>Connect a domain you own to your page.</p>
          </li>
        </ul>
      </section>

      <section id="tools" className="ph-section">
        <h2 className="ph-title">
          The work after the sale.
          <span> Already in your dashboard.</span>
        </h2>
        <ToolList />
      </section>

      <section id="pricing" className="ph-section ph-pricing">
        <h2 className="ph-title">
          Try it for 14 days.
          <span> Then pick a plan.</span>
        </h2>
        <Suspense fallback={<div className="ph-plans-wait" />}>
          <PricingPlans />
        </Suspense>
        <p className="ph-note">
          Prices in USD. No free plan. Subscriptions renew automatically until
          cancelled. 0% platform transaction fee; Stripe processing fees apply
          separately. Domains and external AI subscriptions are separate.{" "}
          <Link href="/subscription-terms">Subscription terms</Link>.
        </p>
      </section>
    </>
  );
}
