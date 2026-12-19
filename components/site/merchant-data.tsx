import Link from "next/link";
import { ArrowUpRight, Check } from "lucide-react";
import { PlanCards } from "@/components/billing-panel";
import { ProductTile } from "@/components/site/chrome";
import { MerchantNav } from "@/components/site/merchant-nav";
import { listProducts } from "@/lib/catalog";
import { platformFeatures } from "@/lib/platform-features";
import { ownerUser } from "@/lib/auth";

// The parts of the homepage that need a database or a session. Each sits in its own Suspense boundary,
// so the rest of the page is sent at once and these arrive as they are ready.

const isSignedIn = () => ownerUser().then(Boolean, () => false);
const flags = () =>
  platformFeatures().then(
    (result) => result.flags,
    () => ({ storefronts: false, assistants: false }),
  );

export async function NavSlot() {
  return <MerchantNav signedIn={await isSignedIn()} />;
}

export async function HeroActions() {
  return (await isSignedIn()) ? (
    <Link href="/admin" className="ph-pill ph-pill-lg">
      Go to your dashboard
    </Link>
  ) : (
    <>
      <Link href="/auth/signup" className="ph-pill ph-pill-lg">
        Start your 14-day trial
      </Link>
      <span>From $19/month afterwards.</span>
    </>
  );
}

export async function StartLink() {
  const signedIn = await isSignedIn();
  return (
    <Link href={signedIn ? "/admin" : "/auth/signup"} className="ph-pill ph-pill-lg">
      {signedIn ? "Go to your dashboard" : "Start your 14-day trial"}
    </Link>
  );
}

export async function PricingPlans() {
  const [{ storefronts }, signedIn] = await Promise.all([flags(), isSignedIn()]);
  return <PlanCards publicPage signedIn={signedIn} growAvailable={storefronts} />;
}

export async function AssistantSection() {
  if (!(await flags()).assistants) return null;
  return (
    <section className="ph-section">
      <div className="ph-assistant">
        <div>
          <h2 className="ph-title">Your assistant can lend a hand.</h2>
          <p>
            Connect Claude, ChatGPT or Gemini to research ideas, read your store
            and prepare drafts. You decide what gets published. Your assistant
            subscription is separate.
          </p>
          <Link href="/admin/connections?tab=assistants" className="ph-more">
            See assistant connections <ArrowUpRight size={16} />
          </Link>
        </div>
        <figure className="ph-chat">
          <p className="ph-chat-ask">Draft a product page for my budgeting template.</p>
          <p className="ph-chat-reply">
            <Check size={16} aria-hidden="true" />
            Draft saved to your workspace. Review it before publishing.
          </p>
          <figcaption>Example conversation</figcaption>
        </figure>
      </div>
    </section>
  );
}

export async function ShopSection() {
  const products = await listProducts(true, "digital").catch(() => []);
  if (!products.length) return null;
  return (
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
  );
}
