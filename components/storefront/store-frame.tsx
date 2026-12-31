import { productPath } from "@/lib/storefront-paths";
import { Fragment } from "react";
import Image from "next/image";
import Script from "next/script";
import { Lock } from "lucide-react";
import type { Storefront } from "@/lib/storefront";
import { POLICY_KINDS, POLICY_TITLES } from "@/lib/store-policies";
import { adPlatforms, themeVariables, THEME_TOKENS } from "@/lib/store-themes";
import { storeFontVariables } from "@/app/s/[slug]/fonts";
import { metaPixelLoader, pixelLoader } from "@/lib/tiktok-pixel";
import { STORE_ID } from "@/lib/store-config";
import type { SitePlace } from "@/lib/visitor";
import { pixelGate, StoreVisitor } from "./store-visitor";
import { CartButton } from "./cart-button";
import { Countdown } from "@/components/countdown";
import { ByCountry } from "./delivery";
import { copyFor, destinationIn, usDestination } from "@/lib/shipping-copy";
import type { DeliveryOptions, ShipCountry } from "@/lib/shipping-countries";

type NavItem = { href: string; label: string; /** Countries whose version of the page has no such section. */ hiddenFor?: ShipCountry[] };

/**
 * The themed shell shared by a store's page, its policies and its order confirmation: brand header,
 * optional section links, and a footer that always links every policy page.
 */
export function StoreFrame({ store, children, nav = [], announcement, shipping, countdownEndsAt, onStorePage = false, sharedPreview = false }: {
  store: Storefront; children: React.ReactNode; nav?: NavItem[]; announcement?: string;
  /** The store and where it delivers, so a US-only offer isn't announced to someone buying from abroad. */
  shipping?: { storeId: string; options: DeliveryOptions };
  /** Adds a live countdown to the announcement bar (lib/store-page.ts). */
  countdownEndsAt?: string | null; onStorePage?: boolean;
  /** A shared draft preview link, which carries its own banner. */
  sharedPreview?: boolean;
}) {
  // A draft is only visible in the owner's preview; keep its links in preview too.
  const place: SitePlace = { storeId: store.product.store_id ?? STORE_ID, storefrontId: store.product.storefront_id ?? null };
  const query = store.product.draft ? "?preview=1" : "";
  const home = `${productPath({ ...store.product, kind: "physical" })}${query}`;
  const policyBase = `${productPath({ ...store.product, kind: "physical" })}/policies`;
  const announcementBar = (text: string) => <p className="st-announcement" data-edit="type:announcement">{countdownEndsAt
    ? <Countdown endsAt={countdownEndsAt} className="st-countdown"><span>{text}</span></Countdown>
    : text}</p>;
  const inEachCountry = (children: React.ReactNode, versions: Partial<Record<ShipCountry, React.ReactNode>>) =>
    shipping && Object.keys(versions).length ? <ByCountry {...shipping} versions={versions}>{children}</ByCountry> : children;
  return (
    <div className={`st ${storeFontVariables}`} data-theme={store.brand.look ? "custom" : store.theme} data-dark={(!store.brand.look && THEME_TOKENS[store.theme].dark) || undefined} style={themeVariables(store.theme, store.brand) as React.CSSProperties}>
      {store.product.draft && !sharedPreview && <p className="st-draft" role="note">Draft preview · only you can see this page</p>}
      {announcement && inEachCountry(announcementBar(announcement), Object.fromEntries([
        ...(shipping?.options.us ? [usDestination(shipping.options)] : []),
        ...(shipping?.options.abroad ?? []).map(({ code }) => destinationIn(shipping!.options, code)),
      ].flatMap((to) => {
        const text = copyFor(announcement, to);
        return text === announcement ? [] : [[to.country, text ? announcementBar(text) : null]];
      })))}
      <header className="st-header" data-edit="brand">
        <div className="st-shell st-header-inner">
          <a className="st-logo" href={onStorePage ? "#top" : home} aria-label={`${store.brand.name} home`}>
            {store.brand.logo
              ? <Image src={store.mediaBase + store.brand.logo} alt={store.brand.name} width={160} height={40} loading="eager" />
              : <span>{store.brand.name}</span>}
          </a>
          {nav.length > 0 && <nav className="st-nav" aria-label="Page sections">{nav.map((item) => <Fragment key={item.href}>{inEachCountry(<a href={item.href}>{item.label}</a>, Object.fromEntries((item.hiddenFor ?? []).map((code) => [code, null])))}</Fragment>)}</nav>}
          <CartButton href={onStorePage ? "#buy" : `${home}#buy`} label="Shop now" />
        </div>
      </header>
      {children}
      <footer className="st-footer" data-edit="brand">
        <div className="st-shell st-footer-inner">
          <div>
            <p className="st-footer-brand">{store.brand.name}</p>
            {store.brand.supportEmail && <p>Questions? <a href={`mailto:${store.brand.supportEmail}`}>{store.brand.supportEmail}</a></p>}
          </div>
          <p className="st-footer-secure"><Lock size={15} aria-hidden /> Secure checkout powered by Stripe</p>
          <p className="st-footer-copy">© {new Date().getFullYear()} {store.brand.name}</p>
        </div>
        {store.policies && (
          <nav className="st-shell st-footer-policies" aria-label="Store policies" data-edit="policies">
            {POLICY_KINDS.map((kind) => <a key={kind} href={`${policyBase}/${kind}${query}`}>{POLICY_TITLES[kind]}</a>)}
            <a href={`${policyBase}/privacy${query}#choices`}>Your privacy choices</a>
          </nav>
        )}
      </footer>
      {/* Ads measurement, when the store has a pixel and the shopper allows it (checked in the loader). */}
      {(store.brand.tiktokPixelId || store.brand.metaPixelId) && <StorePixels store={store} place={place} />}
      {/* A storefront's product sits inside the storefront's own layout, which counts the visit. */}
      {!store.product.draft && !sharedPreview && !place.storefrontId && <StoreVisitor {...place} name={store.brand.name} ads={adPlatforms(store.brand)} privacyHref={`${policyBase}/privacy`} />}
    </div>
  );
}

async function StorePixels({ store, place }: { store: Storefront; place: SitePlace }) {
  const gate = await pixelGate(place);
  return <>
    {store.brand.tiktokPixelId && <Script id="tiktok-pixel" strategy="afterInteractive">{pixelLoader(store.brand.tiktokPixelId, gate)}</Script>}
    {store.brand.metaPixelId && <Script id="meta-pixel" strategy="afterInteractive">{metaPixelLoader(store.brand.metaPixelId, gate)}</Script>}
  </>;
}
