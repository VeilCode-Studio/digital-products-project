import type { Metadata } from "next";
import Link from "next/link";
import { HERO_CLIPS } from "@/lib/hero-clips";
import { MerchantIntro } from "@/components/site/merchant-intro";
import { MerchantNav } from "@/components/site/merchant-nav";
import { ownerUser } from "@/lib/auth";
import { platformFeatures } from "@/lib/platform-features";
import { listProducts } from "@/lib/catalog";
import { ProductTile } from "@/components/site/chrome";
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

const FAQ = [
  [
    "What happens after 14 days?",
    "Choose a paid plan to continue creating, editing and selling. Your login, saved work, billing and existing paid-order handling stay available.",
  ],
  [
    "Do I need my own Stripe account?",
    "Yes. Connect Stripe and complete its account setup before accepting customer payments. Processing fees are charged separately.",
  ],
  [
    "Is my AI assistant included?",
    "You can connect supported assistants to your workspace. Your subscription to that assistant is separate.",
  ],
];

const STEPS = ["Add your first product", "Make it look like yours", "Connect Stripe"];

export default async function Home() {
  const [products, features, signedIn] = await Promise.all([
    listProducts(true, "digital").catch(() => []),
    platformFeatures().catch(() => ({
      flags: { storefronts: false, assistants: false },
    })),
    ownerUser().then(Boolean, () => false),
  ]);
  return (
    <div id="vc-home" className={monaSans.variable}>
      <MerchantNav signedIn={signedIn} />
      <main>
        <MerchantIntro
          signedIn={signedIn}
          clips={HERO_CLIPS}
          growAvailable={features.flags.storefronts}
          assistants={features.flags.assistants}
        />

        <section className="ph-section ph-faq">
          <h2 className="ph-title">Good to know.</h2>
          <div>
            {FAQ.map(([question, answer]) => (
              <details key={question}>
                <summary>{question}</summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>

        {products.length > 0 && (
          <section className="ph-section">
            <h2 className="ph-title">
              From our own shop.
              <span> Bought separately from your subscription.</span>
            </h2>
            <div className="vc ph-shop">
              <div className="vc-products">
                {products.slice(0, 3).map((product) => (
                  <ProductTile key={product.id} product={product} />
                ))}
              </div>
            </div>
            <Link href="/shop" className="ph-more">
              Visit the shop →
            </Link>
          </section>
        )}

        <section className="ph-section">
          <div className="ph-start">
            <div>
              <h2 className="ph-title">Open your store on PodStore.</h2>
              <Link
                href={signedIn ? "/admin" : "/auth/signup"}
                className="ph-pill ph-pill-lg"
              >
                {signedIn ? "Go to your dashboard" : "Start your 14-day trial"}
              </Link>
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
      <footer className="ph-footer">
        <strong>PodStore</strong>
        <nav aria-label="Footer">
          <Link href="/admin">Dashboard</Link>
          <Link href="/shop">Shop</Link>
          <Link href="/subscription-terms">Subscription terms</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/support">Support</Link>
        </nav>
        <span>© {new Date().getFullYear()} PodStore</span>
      </footer>
    </div>
  );
}
