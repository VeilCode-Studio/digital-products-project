import { Fragment, Suspense } from "react";
import { pinterestForStorefront } from "@/lib/pinterest";
import { PinterestEvent, PinterestSave } from "@/components/storefront/pinterest";
import { shopperApps } from "@/lib/workspace-apps";
import { STORE_ID } from "@/lib/store-config";
import type { Storefront } from "@/lib/storefront";
import { ProductHero } from "@/components/storefront/product-hero";
import { reviewSummary, StoreSection } from "@/components/storefront/sections";
import { StoreFrame } from "@/components/storefront/store-frame";
import { RelatedProducts } from "@/components/storefront/related-products";
import { AdEvent } from "@/components/storefront/tiktok";
import { storefrontPixels } from "@/lib/storefront-pixels";
import { JsonLd } from "@/components/site/json-ld";
import { physicalProductLd } from "@/lib/seo";
import { publicProductUrl } from "@/lib/domains";
import { productBreadcrumb } from "@/lib/storefront-seo";
import { approvedReviews, type PublicReview } from "@/lib/reviews";
import { pickRelated } from "@/lib/related-picks";
import type { SiteCollection, SiteProduct } from "@/lib/store-site";
import { SECTION_LABELS, type Section } from "@/lib/store-page";
import { StudioBridge } from "./studio-bridge";
import "@/app/s/[slug]/storefront.css";

/** Products a Related products section may choose from, and the storefront's collections. */
export type RelatedCatalog = { products: SiteProduct[]; collections: SiteCollection[] };

export function heroOf(store: Storefront) {
  const hero = store.page.sections.find((section) => section.type === "hero" && section.enabled);
  return hero?.type === "hero" ? hero : null;
}

/** Whether the page shows a Related products section, so callers load the catalog only when needed. */
export function wantsRelated(store: Storefront) {
  return store.page.sections.some((section) => section.type === "related" && section.enabled);
}

function money(amount: number, currency: string) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: amount % 100 ? 2 : 0 }).format(amount / 100);
}

/**
 * Approved buyer reviews (lib/reviews.ts) go first in the store's reviews section, labelled as verified.
 * A store without a reviews section gets one, placed before the FAQ or closing call to action.
 */
function withVerifiedReviews(sections: Section[], verified: PublicReview[]): Section[] {
  if (!verified.length) return sections;
  const items = verified.map((review) => ({ name: review.display_name, location: "Verified buyer", rating: review.rating, title: review.title ?? "", text: review.body ?? "", media: null }));
  const index = sections.findIndex((section) => section.type === "reviews");
  if (index >= 0) {
    const existing = sections[index];
    if (existing.type !== "reviews") return sections;
    return sections.map((section, at) => at === index ? { ...existing, data: { ...existing.data, items: [...items, ...existing.data.items] } } : section);
  }
  const before = sections.findIndex((section) => section.type === "faq" || section.type === "final_cta");
  const added: Section = { id: "verified-reviews", type: "reviews", enabled: true, data: { title: "What customers say", items } };
  return before >= 0 ? [...sections.slice(0, before), added, ...sections.slice(before)] : [...sections, added];
}

/**
 * A physical product's page: the live store page, the owner's preview, and a shared draft preview link
 * (sharedPreview: no ads measurement or search data, and the bag stays a demo) all render this.
 */
export async function PhysicalProductView({ store, cancelled = false, sharedPreview = false, related = null, studio = false, variant }: {
  store: Storefront & { variants: Storefront["variants"] };
  cancelled?: boolean;
  /** The variant a link asked for (?variant=<id>, as Google Shopping links do); the first one otherwise. */
  variant?: string;
  sharedPreview?: boolean;
  related?: RelatedCatalog | null | Promise<RelatedCatalog | null>;
  /** Inside the store editor: clicking the page opens what edits it (components/storefront/studio-bridge.tsx). */
  studio?: boolean;
}) {
  const hero = heroOf(store)!;
  const storeId = store.product.store_id ?? STORE_ID;
  const storefrontId = store.product.storefront_id;
  const liveBrand = storefrontId && !sharedPreview && !studio && !store.product.draft;
  const [apps, ratings, sitePixels, canonical, pinterest] = await Promise.all([
    shopperApps(storeId),
    store.product.draft ? null : approvedReviews(store.product.id, store.product.store_id).catch(() => null),
    liveBrand ? storefrontPixels(storeId, storefrontId) : null,
    publicProductUrl({ ...store.product, kind: "physical" }),
    liveBrand ? pinterestForStorefront(storeId, storefrontId).catch(() => null) : null,
  ]);
  // A single-product store's free-shipping goal, with the app (storefront products use their storefront's, in the bag).
  const stockAlertsStore = apps.includes("stock_alerts") && store.variants.some((variant) => variant.soldOut) ? storeId : null;
  const freeShipping = store.page.freeShipping && !storefrontId && apps.includes("free_shipping")
    ? store.page.freeShipping : null;
  const sections = withVerifiedReviews(store.page.sections.filter((section) => section.enabled), ratings?.reviews ?? []);
  const announcement = sections.find((section) => section.type === "announcement");
  const lowest = Math.min(...store.variants.map((variant) => variant.price));
  const variesInPrice = store.variants.some((variant) => variant.price !== lowest);
  const priceLabel = `${variesInPrice ? "from " : ""}${money(lowest, store.product.currency)}`;
  const ctx = { mediaBase: store.mediaBase, productName: store.product.name, currency: store.product.currency, shipping: store.shipping, priceLabel };
  const has = (type: string) => sections.some((section) => section.type === type);
  const reviews = sections.find((section) => section.type === "reviews");
  const rating = reviews?.type === "reviews" && reviews.data.items.length ? reviewSummary(reviews.data.items) : null;
  const nav = [
    has("features") || has("benefits") ? { href: `#${sections.find((section) => section.type === "features" || section.type === "benefits")!.id}`, label: "Features" } : null,
    has("specs") ? { href: `#${sections.find((section) => section.type === "specs")!.id}`, label: "Details" } : null,
    has("guarantee") ? { href: `#${sections.find((section) => section.type === "guarantee")!.id}`, label: "Shipping" } : null,
    rating ? { href: "#reviews", label: "Reviews" } : null,
    has("faq") ? { href: `#${sections.find((section) => section.type === "faq")!.id}`, label: "FAQ" } : null,
  ].filter((item): item is { href: string; label: string } => item !== null);
  const pixels = !sharedPreview && (store.brand.tiktokPixelId || store.brand.metaPixelId || sitePixels?.tiktokPixelId || sitePixels?.metaPixelId);
  const pinMedia = hero.data.media.find((item) => item.kind === "image");

  return (
    <StoreFrame store={store} nav={nav} sharedPreview={sharedPreview} announcement={announcement?.type === "announcement" ? announcement.data.text : undefined} countdownEndsAt={announcement?.type === "announcement" && apps.includes("countdown") ? announcement.data.endsAt : null} onStorePage>
      {pixels && <AdEvent event="ViewContent" params={{
        content_type: "product", content_id: store.product.id, content_name: store.product.name, currency: store.product.currency.toUpperCase(), value: lowest / 100,
      }} />}
      {!store.product.draft && !sharedPreview && <JsonLd data={physicalProductLd(store, hero.data.media.filter((item) => item.kind === "image").map((item) => store.mediaBase + item.path).slice(0, 6), ratings, canonical)} />}
      {!store.product.draft && !sharedPreview && <Suspense fallback={null}><PhysicalBreadcrumb product={store.product} canonical={canonical} /></Suspense>}
      <main id="top">
        {cancelled && <p className="st-shell st-notice" role="status">Checkout was cancelled and you haven&apos;t been charged.</p>}
        {pinterest?.tagId && <PinterestEvent event="pagevisit" data={{ currency: store.product.currency.toUpperCase(), line_items: store.variants.slice(0, 1).map((v) => ({ product_id: v.id, product_name: store.product.name, product_price: v.price / 100 })) }} />}
        {sections.map((section) => section.type === "hero"
          ? <Fragment key={section.id}><ProductHero productId={store.product.id} name={store.product.name} tagline={store.product.tagline}
              headline={section.data.headline} subheadline={section.data.subheadline} media={section.data.media}
              highlights={section.data.highlights} badges={section.data.badges} offers={section.data.offers} rating={rating} variants={store.variants} options={store.options}
              shipping={store.shipping} currency={store.product.currency} mediaBase={store.mediaBase} draft={store.product.draft} initialVariant={variant} freeShipping={freeShipping} stockAlertsStore={stockAlertsStore} />
              {pinterest?.saveButton && pinMedia && <div className="st-shell st-pin-row"><PinterestSave url={canonical} media={store.mediaBase + pinMedia.path} description={store.product.tagline ? `${store.product.name} - ${store.product.tagline}` : store.product.name} /></div>}</Fragment>
          : section.type === "related"
            ? related instanceof Promise
              ? <Suspense key={section.id} fallback={null}><LivePhysicalRelated productId={store.product.id} section={section} catalog={related} /></Suspense>
              : <PhysicalRelated key={section.id} productId={store.product.id} section={section} catalog={related} />
            : <StoreSection key={section.id} section={section} ctx={ctx} />)}
      </main>
      {studio && <StudioBridge sections={store.page.sections.filter((section) => section.enabled).map((section) => ({ id: section.id, type: section.type, label: SECTION_LABELS[section.type] }))} />}
    </StoreFrame>
  );
}

async function PhysicalBreadcrumb({ product, canonical }: { product: Storefront["product"]; canonical: string }) {
  return <JsonLd data={await productBreadcrumb(product, canonical)} />;
}

type PhysicalRelatedProps = { productId: string; section: Extract<Section, { type: "related" }>; catalog: RelatedCatalog | null };

function PhysicalRelated({ productId, section, catalog }: PhysicalRelatedProps) {
  return <RelatedProducts id={section.id} title={section.data.title} layout={section.data.layout}
    products={catalog ? pickRelated(productId, catalog.products, section.data, catalog.collections) : []} />;
}

async function LivePhysicalRelated({ productId, section, catalog }: Omit<PhysicalRelatedProps, "catalog"> & { catalog: Promise<RelatedCatalog | null> }) {
  return <PhysicalRelated productId={productId} section={section} catalog={await catalog} />;
}
