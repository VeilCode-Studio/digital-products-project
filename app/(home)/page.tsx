import type { Metadata } from "next";
import { HERO_CLIPS } from "@/lib/hero-clips";

import Link from "next/link";
import { MerchantIntro } from "@/components/site/merchant-intro";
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
  title: { absolute: "VeilCode Studio | Your products. Your own thing." },
  description:
    "Create digital and physical product pages, customize your look and connect Stripe. Try VeilCode Studio for 14 days.",
  alternates: { canonical: "/" },
};
export default async function Home() {
  const [products, features] = await Promise.all([
    listProducts(true, "digital").catch(() => []),
    platformFeatures().catch(() => ({ flags: { storefronts: false } })),
  ]);
  const clips = HERO_CLIPS;
  return (
    <div id="vc-home" className={"vc " + monaSans.variable}>
      <main>
        <MerchantIntro
          clips={clips}
          growAvailable={features.flags.storefronts}
        />
        <section id="collection" className="merchant-platform">
          <div className="merchant-section-heading">
            <p className="merchant-kicker">FROM OUR OWN STUDIO</p>
            <h2>See what we’re making.</h2>
            <p>
              Practical digital products from our own shop. Shop purchases are
              separate from your platform subscription.
            </p>
            <Link href="/shop">Visit the studio shop →</Link>
          </div>
          <div className="vc-products">
            {products.slice(0, 3).map((product) => (
              <ProductTile key={product.id} product={product} />
            ))}
          </div>
        </section>
        <section id="questions" className="merchant-platform">
          <div className="merchant-section-heading">
            <h2>A few things to know.</h2>
          </div>
          <dl className="merchant-faq">
            <div>
              <dt>What happens after 14 days?</dt>
              <dd>
                Choose a paid plan to continue creating, editing and selling.
                Your login, saved work, billing and existing paid-order handling
                stay available.
              </dd>
            </div>
            <div>
              <dt>Do I need my own Stripe account?</dt>
              <dd>
                Yes. Connect Stripe and complete its account setup before
                accepting customer payments. Processing fees are charged
                separately.
              </dd>
            </div>
            <div>
              <dt>Is my AI assistant included?</dt>
              <dd>
                You can connect supported assistants to your workspace. Your
                subscription to that assistant is separate.
              </dd>
            </div>
          </dl>
        </section>
      </main>
      <footer className="merchant-footer">
        <strong>VeilCode Studio</strong>
        <nav aria-label="Footer">
          <Link href="/admin">Dashboard</Link>
          <Link href="/shop">Studio shop</Link>
          <Link href="/subscription-terms">Subscription terms</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/support">Support</Link>
        </nav>
        <span>© {new Date().getFullYear()} VeilCode Studio</span>
      </footer>
    </div>
  );
}
