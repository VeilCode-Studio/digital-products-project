import Link from "next/link";
import Image from "next/image";
import {
  ArrowUpRight,
  ArrowRight,
  Check,
  Package,
  Palette,
  CreditCard,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { MerchantHero } from "./merchant-hero";
import { PlanCards } from "@/components/billing-panel";
export function MerchantIntro({
  clips,
  growAvailable,
}: {
  clips: string[];
  growAvailable: boolean;
}) {
  return (
    <>
      <header className="merchant-nav">
        <Link href="/" className="merchant-brand">
          <Image src="/brand/podstore-mark.svg" alt="" width={34} height={34} />
          VeilCode Studio
        </Link>
        <nav aria-label="Platform">
          <a href="#platform">The platform</a>
          <a href="#pricing">Pricing</a>
          <Link href="/admin">
            Dashboard <ArrowUpRight size={15} />
          </Link>
        </nav>
        <Button render={<Link href="/auth/signup" />}>
          Start your 14-day trial <ArrowUpRight size={15} />
        </Button>
      </header>
      <section className="merchant-hero">
        <div className="merchant-hero-copy">
          <p className="merchant-kicker">FOR THE BUSINESS YOU WANT TO BUILD</p>
          <h1>
            Your ideas.
            <br />
            Your products.
            <br />
            <em>Your own thing.</em>
          </h1>
          <p>
            Create a home for your digital and physical products. Make it look
            like you, connect Stripe and manage the work behind every sale.
          </p>
          <Button render={<Link href="/auth/signup" />}>
            Start your 14-day trial <ArrowRight size={18} />
          </Button>
          <span className="merchant-hero-note">
            From $19/month after your trial. No free plan.
          </span>
        </div>
        <MerchantHero clips={clips} />
      </section>
      <section id="platform" className="merchant-platform">
        <div className="merchant-section-heading">
          <p className="merchant-kicker">LESS GETTING IN THE WAY</p>
          <h2>
            A small business.
            <br />A proper place to run it.
          </h2>
          <p>
            From the first product page to the next order, keep your selling
            workflow together.
          </p>
        </div>
        <div className="merchant-features">
          {[
            {
              Icon: Package,
              n: "01",
              title: "Something digital. Something physical.",
              body: "Sell downloads with paid-order delivery, or build a dedicated product page with variants and shipping settings.",
            },
            {
              Icon: Palette,
              n: "02",
              title: "A look that belongs to you.",
              body: "Start with a style, then choose your colors, typography and page layout. Preview your work before publishing.",
            },
            {
              Icon: CreditCard,
              n: "03",
              title: "Your sales. Your Stripe account.",
              body: "Connect Stripe to receive customer payments. Manage orders, discounts and analytics from your workspace.",
            },
          ].map(({ Icon, n, title, body }) => (
            <article key={n}>
              <div>
                <Icon size={28} />
                <span>{n}</span>
              </div>
              <h3>{title}</h3>
              <p>{body}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="merchant-assistants">
        <div>
          <p className="merchant-kicker">WORK WITH THE ASSISTANT YOU KNOW</p>
          <h2>
            A second pair of hands.
            <br />
            Still your business.
          </h2>
          <p>
            Connect Claude, ChatGPT or Gemini and their supported command-line
            tools to research products, read your store and prepare drafts. You
            stay in control of what you publish.
          </p>
          <Link href="/admin/connections">
            Explore assistant connections <ArrowUpRight size={17} />
          </Link>
        </div>
        <div
          className="merchant-assistant-visual"
          aria-label="Supported assistant connections"
        >
          <span>Claude</span>
          <span>ChatGPT</span>
          <span>Gemini</span>
          <div>
            <Check size={18} />
            Research → Draft → Review
          </div>
          <small>Your assistant subscription is separate.</small>
        </div>
      </section>
      <section id="pricing" className="merchant-pricing">
        <div className="merchant-section-heading">
          <p className="merchant-kicker">ONE CLEAR NEXT STEP</p>
          <h2>
            Try it for 14 days.
            <br />
            Choose what comes next.
          </h2>
          <p>
            No forever-free tier. Keep your login and saved work after the
            trial; subscribe to continue using the platform.
          </p>
        </div>
        <PlanCards publicPage growAvailable={growAvailable} />
        <p className="merchant-pricing-note">
          Prices in USD. Subscriptions renew automatically until cancelled. 0%
          platform transaction fee; Stripe processing fees apply separately.
          Domains and external AI subscriptions are separate.{" "}
          <Link href="/subscription-terms">Subscription terms</Link>.
        </p>
      </section>
    </>
  );
}
