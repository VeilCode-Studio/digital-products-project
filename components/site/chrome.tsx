import { legalPath, productPath, storePath } from "@/lib/storefront-paths";
import Image from "next/image";
import { Wordmark } from "./wordmark";
import { STORE_ID } from "@/lib/store-config";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { CatalogProduct, Store } from "@/lib/catalog.types";
import { formatMoney } from "@/lib/store-config";
import { LEGAL_KINDS, LEGAL_TITLES } from "@/lib/site-legal";
import { Monogram } from "./monogram";
import { SUPPORT_EMAIL } from "@/lib/platform-email";

// The studio's shared page furniture: header, footer and product tile, used by the homepage and product pages.
// Styles live in app/studio.css under the .vc root.

export const SUPPORT_FALLBACK = SUPPORT_EMAIL;

/** Cover served through next/image at a versioned path, so it is resized and converted for each screen. */
export const coverSrc = (product: CatalogProduct) => `/api/products/${encodeURIComponent(product.id)}/cover/${product.revision}`;
export const shortName = (product: CatalogProduct) => product.name.split(":")[0].trim();

/**
 * `base` is "" on the shop's own page (links jump within the page) and its address elsewhere (links go back to its sections).
 * Product pages leave out the shop button so the buy button is the one call to action.
 */
export function SiteHeader({ base = "", nav = true, cta = true, store }: { base?: string; store?: Store; nav?: boolean; cta?: boolean }) {
  return (
    <header className="vc-header" data-header>
      <div className="vc-header-inner vc-wrap">
        <Link href={store ? storePath(store.id) || "/" : "/"} className="vc-brand" aria-label={`${store?.name ?? "PodStore"} home`}>
          <Image src="/brand/podstore-mark.svg" alt="" width={32} height={32} />
          <span>{store?.name ?? <>Pod<span>Store</span></>}</span>
        </Link>
        {nav && (
          <nav className="vc-nav" aria-label="Main">
            <a href={`${base}#collection`}>Collection</a>
            <a href={`${base}#why`}>Why PodStore</a>
            <a href={`${base}#questions`}>Questions</a>
          </nav>
        )}
        <div className="vc-header-actions">
          {!store && <Link href="/admin" className="vc-text-link">Dashboard <ArrowUpRight size={15}/></Link>}
          {nav && cta && <a className="vc-button vc-button-sm" href={`${base}#collection`}>Shop the collection</a>}
        </div>
      </div>
    </header>
  );
}

export function SiteFooter({ store, products, support, base = "" }: { store: Store; products: CatalogProduct[]; support: string; base?: string }) {
  const listed = products.filter((product) => product.price_amount !== null).slice(0, 4);
  // The platform's own shop is shown as PodStore here; a merchant's storefront carries the merchant's name.
  const own = !store.id || store.id === STORE_ID;
  const name = own ? "PodStore" : store.name;
  return (
    <footer className="vc-footer">
      <div className="vc-wrap">
        <div className="vc-footer-top">
          <div className="vc-footer-brand">
            <Image src="/brand/podstore-mark.svg" alt="" width={40} height={40} />
            <p>{store.tagline || "Good systems. Better work."}</p>
          </div>
          <nav className="vc-footer-nav" aria-label="Footer">
            <div>
              <h3>Shop</h3>
              <a href={`${base}#collection`}>The collection</a>
              {listed.map((product) => <Link key={product.id} href={productPath(product)}>{shortName(product)}</Link>)}
            </div>
            <div>
              <h3>{own ? "PodStore" : "Studio"}</h3>
              {own && <Link href="/">Run your own store</Link>}
              {!own && store.website_url && <a href={store.website_url} target="_blank" rel="noopener noreferrer">{store.name}</a>}
              <a href={`mailto:${support}`}>Support</a>
              <Link href="/admin">{own ? "Sign in" : "Studio login"}</Link>
            </div>
            <div>
              <h3>Legal</h3>
              {LEGAL_KINDS.map((kind) => <Link key={kind} href={legalPath(kind, store.id || undefined)}>{LEGAL_TITLES[kind]}</Link>)}
              <Link href={`${legalPath("privacy", store.id || undefined)}#choices`}>Your privacy choices</Link>
            </div>
          </nav>
        </div>
        {!own && <Wordmark name={store.name} />}
        <div className="vc-footer-base">
          <span>© {new Date().getFullYear()} {name || "PodStore"}</span>
          <span>Secure payments by Stripe</span>
        </div>
      </div>
    </footer>
  );
}

export function ProductTile({ product, eager = false }: { product: CatalogProduct; eager?: boolean }) {
  const available = product.price_amount !== null;
  const body = (
    <>
      <div className="vc-product-stage">
        {product.cover_path
          ? <Image src={coverSrc(product)} alt={`${product.name} cover`} width={1600} height={1600} sizes="(max-width: 900px) 84vw, 44vw" loading={eager ? "eager" : "lazy"} />
          : <Monogram className="vc-product-mark" />}
      </div>
      <div className="vc-product-info">
        <h3>{product.name}</h3>
        {product.tagline && <p>{product.tagline}</p>}
        <div className="vc-product-meta">
          <span className="vc-price">{available ? formatMoney(product.price_amount!, product.currency) : "Coming soon"}</span>
          {available && <span className="vc-product-cta">View details <ArrowUpRight size={17} aria-hidden="true" /></span>}
        </div>
      </div>
    </>
  );
  return available
    ? <Link href={productPath(product)} className="vc-product" data-reveal>{body}</Link>
    : <div className="vc-product" data-reveal>{body}</div>;
}
