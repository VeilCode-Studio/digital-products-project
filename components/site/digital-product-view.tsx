import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import {
  ArrowUpRight,
  Check,
  CreditCard,
  Download,
  Eye,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { getStore } from "@/lib/catalog";
import type { CatalogProduct } from "@/lib/catalog.types";
import { formatMoney } from "@/lib/store-config";
import { StoreVisitor } from "@/components/storefront/store-visitor";
import { ProductViewed } from "@/components/storefront/visitor-client";
import { CheckoutButton } from "@/components/checkout-button";
import { Monogram } from "@/components/site/monogram";
import { DigitalProductGallery, type DigitalProductImage } from "@/components/site/digital-product-gallery";
import { digitalGallery, digitalGallerySrc } from "@/lib/digital-gallery";
import { getSupabase } from "@/lib/supabase";
import { getEnv } from "@/lib/env";
import { PageEffects } from "@/components/site/page-effects";
import { StickyBuy } from "@/components/site/sticky-buy";
import { SUPPORT_FALLBACK, coverSrc, shortName } from "@/components/site/chrome";
import { JsonLd } from "@/components/site/json-ld";
import { GiftSignup } from "@/components/site/gift-signup";
import { ProductGoodToKnow, ProductSave } from "@/components/catalog/product-extras";
import { currentGift } from "@/lib/subscribers";
import { approvedReviews } from "@/lib/reviews";
import { ProductReviews } from "@/components/site/product-reviews";
import { digitalProductLd } from "@/lib/seo";
import { publicProductUrl } from "@/lib/domains";
import { productBreadcrumb } from "@/lib/storefront-seo";
import { legalPath } from "@/lib/storefront-paths";
import { LEGAL_TITLES } from "@/lib/site-legal";
import { monaSans } from "@/app/studio-fonts";
import "@/app/studio.css";

/** One suggestion under a digital product: where it goes, its cover and its price. */
export type RelatedTileData = {
  id: string;
  name: string;
  tagline: string;
  href: string;
  image: string | null;
  price: string | null;
};

const ROOT_ID = "vc-product";

// No site navigation or full footer here: a buyer who lands on a product (often from an ad) sees only that
// product, its suggestions and the privacy policy.

/**
 * A digital product's page: the live page, the owner's preview and a shared draft preview link
 * (sharedPreview: checkout, saving, search data and the gift offer are off) all render this.
 */
export async function DigitalProductView({
  product,
  related,
  cancelled = false,
  sharedPreview = false,
  sharedCover,
  privacyHref,
  linkedReview,
}: {
  product: CatalogProduct;
  related: RelatedTileData[] | Promise<RelatedTileData[]>;
  cancelled?: boolean;
  sharedPreview?: boolean;
  /** The cover address a shared preview signed for this product. */
  sharedCover?: string | null;
  privacyHref?: string;
  /** The review a link asked for (?review=<id>). */
  linkedReview?: unknown;
}) {
  const draft = product.status !== "published";
  const store = await getStore(product.store_id);
  const price =
    product.price_amount === null
      ? "Price not set"
      : formatMoney(product.price_amount, product.currency);
  const support = store.support_email || SUPPORT_FALLBACK;
  const paragraphs = product.description
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  // A draft's cover is owner-only, so it can't go through the image optimizer, which fetches without cookies.
  // A shared preview passes its own short-lived cover address.
  const cover =
    sharedCover ??
    (draft
      ? `/api/products/${encodeURIComponent(product.id)}/cover?preview=1&v=${product.revision}`
      : coverSrc(product));
  const showcase = digitalGallery(product.showcase_images, product.store_id, product.id);
  const images: DigitalProductImage[] = product.cover_path && (!sharedPreview || sharedCover)
    ? [{ src: cover, alt: `${product.name} cover`, unoptimized: draft || !!sharedCover }]
    : [];
  const showcaseImages = await Promise.all(showcase.map(async (image, index): Promise<DigitalProductImage | null> => {
    const src = sharedPreview
      ? (await getSupabase().storage.from(getEnv().SUPABASE_BUCKET).createSignedUrl(image.path, 600)).data?.signedUrl
      : digitalGallerySrc(product.id, product.revision, index, draft);
    return src ? { src, alt: `${product.name} preview ${index + 1}`, unoptimized: draft || sharedPreview } : null;
  }));
  for (const image of showcaseImages) if (image) images.push(image);

  return (
    <div id={ROOT_ID} className={`vc vc-pd-page ${monaSans.variable}`}>
      <PageEffects rootId={ROOT_ID} />

      <main className="vc-wrap vc-pd">
        {draft && !sharedPreview && (
          <div className="vc-pd-draft" role="status">
            <Eye size={18} aria-hidden="true" />
            <p>
              <strong>Draft preview.</strong> Only you can see this page.
              Publish the product to start selling.
            </p>
            <Link href={`/admin/products/${encodeURIComponent(product.id)}`}>
              Back to the editor
            </Link>
          </div>
        )}
        <header className="vc-pd-masthead">
          <span className="vc-pd-brand"><Monogram className="vc-pd-brand-mark" />{store.name}</span>
          <span className="vc-pd-format"><Download size={15} aria-hidden="true" /> Digital download</span>
        </header>
        <div className="vc-pd-grid">
          <div className="vc-pd-visual">
            <DigitalProductGallery images={images} />
          </div>

          <div className="vc-pd-details">
            <h1 className="vc-pd-title">{product.name}</h1>
            {product.tagline && (
              <p className="vc-pd-tagline">{product.tagline}</p>
            )}
            <p className="vc-pd-price">
              <strong>{price}</strong>
              <span>One-time purchase in {product.currency.toUpperCase()}</span>
            </p>
            {cancelled && (
              <p className="vc-pd-notice" role="status">
                You haven’t been charged. It’s here whenever you’re ready.
              </p>
            )}
            <div id="buy">
              {draft || sharedPreview ? (
                <button
                  type="button"
                  className="vc-button vc-buy-button is-draft"
                  disabled
                >
                  {sharedPreview
                    ? "Checkout is off in this preview"
                    : "Checkout opens once published"}
                </button>
              ) : (
                <CheckoutButton productId={product.id} price={price} />
              )}
              {!draft && !sharedPreview && <ProductSave id={product.id} name={product.name} />}
            </div>
            <ul className="vc-pd-assure">
              <li>
                <Download size={18} aria-hidden="true" /> Instant download
              </li>
              <li>
                <ShieldCheck size={18} aria-hidden="true" /> Secure checkout
              </li>
              <li>
                <Mail size={18} aria-hidden="true" /> Delivered by email
              </li>
            </ul>
          </div>
        </div>

        <div className="vc-pd-story">
          <div className="vc-pd-story-main">
            {paragraphs.length > 0 && (
              <div className="vc-pd-block vc-pd-description">
                <h2>About this product</h2>
                {paragraphs.map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))}
              </div>
            )}
            {product.includes.length > 0 && (
              <div className="vc-pd-block">
                <h2>What’s inside</h2>
                <ul className="vc-pd-includes">
                  {product.includes.map((item) => (
                    <li key={item}>
                      <span>
                        <Check size={15} aria-hidden="true" />
                      </span>
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="vc-pd-story-side">
            <div className="vc-pd-block">
              <h2>How delivery works</h2>
              <ol className="vc-pd-steps">
                <li>
                  <CreditCard size={20} aria-hidden="true" />
                  <div>
                    <strong>Pay securely</strong>
                    <span>
                      Checkout is handled by Stripe. No account needed.
                    </span>
                  </div>
                </li>
                <li>
                  <Mail size={20} aria-hidden="true" />
                  <div>
                    <strong>Check your inbox</strong>
                    <span>
                      Your download link arrives by email right after payment.
                    </span>
                  </div>
                </li>
                <li>
                  <Download size={20} aria-hidden="true" />
                  <div>
                    <strong>Download and keep</strong>
                    <span>
                      The link works for 14 days and up to 5 downloads.
                    </span>
                  </div>
                </li>
              </ol>
            </div>
            <p className="vc-pd-support">
              Questions before buying?{" "}
              <a href={`mailto:${support}`}>Email the studio</a>. For refund
              requests or problems with a purchase, email us from the address
              you used at checkout.
            </p>
            <ProductGoodToKnow kind="digital" />
          </div>
        </div>
      </main>

      {!draft && !sharedPreview && (
        <>
          <ProductViewed productId={product.id} storeId={product.store_id} storefrontId={product.storefront_id ?? null} />
          {!product.storefront_id && <StoreVisitor storeId={product.store_id} storefrontId={null} name={store.name} privacyHref={legalPath("privacy", product.store_id)} />}
          <Suspense fallback={null}><DigitalReviews product={product} storeName={store.name} linked={linkedReview} /></Suspense>
          {!product.storefront_id && <Suspense fallback={null}><DigitalGift product={product} /></Suspense>}
        </>
      )}
      {Array.isArray(related)
        ? <DigitalRelated products={related} />
        : <Suspense fallback={null}><LiveDigitalRelated products={related} /></Suspense>}

      <footer className="vc-pd-foot vc-wrap">
        <span>
          © {new Date().getFullYear()} {store.name}
        </span>
        <nav aria-label="Policies">
          {(["terms", "refunds", "privacy"] as const).map((kind) => (
            <Link key={kind} href={privacyHref ? privacyHref.replace(/privacy$/, kind) : product.storefront_id ? `/sites/${product.storefront_id}/${kind}` : legalPath(kind, product.store_id)}>
              {LEGAL_TITLES[kind]}
            </Link>
          ))}
          <Link href={`${privacyHref ?? (product.storefront_id ? `/sites/${product.storefront_id}/privacy` : legalPath("privacy", product.store_id))}#choices`}>Your privacy choices</Link>
        </nav>
      </footer>
      {!draft && !sharedPreview && (
        <StickyBuy targetId="buy">
          <div className="vc-buybar-info">
            <strong>{shortName(product)}</strong>
            <span>{price}</span>
          </div>
          <CheckoutButton productId={product.id} price={price} compact />
        </StickyBuy>
      )}
    </div>
  );
}

async function DigitalReviews({ product, storeName, linked }: { product: CatalogProduct; storeName: string; linked: unknown }) {
  const [ratings, canonical] = await Promise.all([
    approvedReviews(product.id, product.store_id, linked).catch(() => null),
    publicProductUrl(product),
  ]);
  return (
    <>
      <JsonLd data={digitalProductLd(product, ratings, canonical, storeName)} />
      <JsonLd data={await productBreadcrumb(product, canonical)} />
      {ratings && <ProductReviews reviews={ratings.reviews} average={ratings.average} />}
    </>
  );
}

async function DigitalGift({ product }: { product: CatalogProduct }) {
  const gift = await currentGift(product.store_id).catch(() => null);
  return gift && gift.id !== product.id
    ? <GiftSignup storeId={product.store_id} storefrontId={product.storefront_id} name={gift.shortName} tagline={gift.tagline} />
    : null;
}

async function LiveDigitalRelated({ products }: { products: Promise<RelatedTileData[]> }) {
  return <DigitalRelated products={await products} />;
}

function DigitalRelated({ products }: { products: RelatedTileData[] }) {
  if (!products.length) return null;
  return (
    <section className="vc-related vc-wrap" aria-labelledby="vc-related-title">
      <div className="vc-related-head">
        <p className="vc-eyebrow">Pairs well with</p>
        <h2 id="vc-related-title">You might also like</h2>
      </div>
      <div className="vc-related-grid">
        {products.map((product) => <RelatedTile key={product.id} tile={product} />)}
      </div>
    </section>
  );
}

/** A smaller card than the homepage's, so suggestions never compete with the product above them. */
function RelatedTile({ tile: product }: { tile: RelatedTileData }) {
  return (
    <Link
      href={product.href}
      className="vc-related-card"
    >
      <div className="vc-related-thumb">
        {product.image ? (
          <Image
            src={product.image}
            alt=""
            fill
            unoptimized
            sizes="(max-width: 600px) 96px, (max-width: 900px) 44vw, 22vw"
          />
        ) : (
          <Monogram className="vc-product-mark" />
        )}
      </div>
      <div className="vc-related-info">
        <h3>{product.name}</h3>
        {product.tagline && <p>{product.tagline}</p>}
        <span className="vc-related-price">
          {product.price}{" "}
          <ArrowUpRight size={16} aria-hidden="true" />
        </span>
      </div>
    </Link>
  );
}
