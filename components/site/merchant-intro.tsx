import Link from "next/link";
import Image from "next/image";
import {
  ArrowUpRight,
  BarChart3,
  Check,
  Globe,
  Mail,
  PackageCheck,
  Percent,
  Star,
  TrendingUp,
} from "lucide-react";
import { MerchantHero } from "./merchant-hero";
import { PlanCards } from "@/components/billing-panel";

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

export function MerchantIntro({
  clips,
  growAvailable,
  assistants,
}: {
  clips: string[];
  growAvailable: boolean;
  assistants: boolean;
}) {
  return (
    <>
      <header className="ph-nav">
        <Link href="/" className="ph-brand">
          <Image src="/brand/podstore-mark.svg" alt="" width={32} height={32} />
          PodStore
        </Link>
        <nav aria-label="Platform">
          <a href="#sell">What you can sell</a>
          <a href="#tools">Tools</a>
          <a href="#pricing">Pricing</a>
        </nav>
        <div className="ph-nav-actions">
          <Link href="/admin/login">Sign in</Link>
          <Link href="/auth/signup" className="ph-pill">
            Start trial
          </Link>
        </div>
      </header>

      <section className="ph-hero">
        <MerchantHero clips={clips} />
        <div className="ph-hero-copy">
          <h1>
            Sell what
            <br />
            you make.
          </h1>
          <p>
            Digital downloads and physical products, pages that look like you,
            and payments to your own Stripe account.
          </p>
          <div className="ph-actions">
            <Link href="/auth/signup" className="ph-pill ph-pill-lg">
              Start your 14-day trial
            </Link>
            <span>From $19/month afterwards.</span>
          </div>
        </div>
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

      {assistants && (
        <section className="ph-section">
          <div className="ph-assistant">
            <div>
              <h2 className="ph-title">Your assistant can lend a hand.</h2>
              <p>
                Connect Claude, ChatGPT or Gemini to research ideas, read your
                store and prepare drafts. You decide what gets published. Your
                assistant subscription is separate.
              </p>
              <Link href="/admin/connections" className="ph-more">
                See assistant connections <ArrowUpRight size={16} />
              </Link>
            </div>
            <figure className="ph-chat">
              <p className="ph-chat-ask">
                Draft a product page for my budgeting template.
              </p>
              <p className="ph-chat-reply">
                <Check size={16} aria-hidden="true" />
                Draft saved to your workspace. Review it before publishing.
              </p>
              <figcaption>Example conversation</figcaption>
            </figure>
          </div>
        </section>
      )}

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
        <ul className="ph-tools">
          {TOOLS.map(({ Icon, title, body }) => (
            <li key={title}>
              <Icon size={22} aria-hidden="true" />
              <h3>{title}</h3>
              <p>{body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section id="pricing" className="ph-section ph-pricing">
        <h2 className="ph-title">
          Try it for 14 days.
          <span> Then pick a plan.</span>
        </h2>
        <PlanCards publicPage growAvailable={growAvailable} />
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
