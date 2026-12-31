import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { STORE_ID } from "@/lib/store-config";
import { legalPath, storePath } from "@/lib/storefront-paths";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getStore, listProducts } from "@/lib/catalog";
import type { Store } from "@/lib/catalog.types";
import { LEGAL_KINDS, LEGAL_TITLES, LEGAL_UPDATED, legalDocument, type LegalKind } from "@/lib/site-legal";
import { storefrontLegalDocument, storefrontLegalTitles } from "@/lib/storefront-legal";
import { storefrontGoods } from "@/lib/storefront-legal-data";
import { monaSans } from "@/app/studio-fonts";
import { SiteFooter, SiteHeader, SUPPORT_FALLBACK } from "./chrome";
import { PageEffects } from "./page-effects";
import { requestedPublishedSite, requestedStorefrontId, requestSiteProducts } from "@/lib/storefront-request";
import { siteBaseForRequest } from "@/lib/site-domains";
import { SiteLegalPage } from "@/components/catalog/site-pages";
import { pinterestForStorefront } from "@/lib/pinterest";
import { siteAdPlatforms, storefrontPixels } from "@/lib/storefront-pixels";
import { PrivacyChoices, StoreVisitor } from "@/components/storefront/store-visitor";

// One layout for a shop's /support, /privacy, /terms, /refunds and /data-deletion. PodStore's own are in platform-legal-page.tsx. Styles: app/studio.css (.vc-legal).

const FALLBACK_STORE: Store = { id: "", owner_user_id: null, name: "PodStore", tagline: "", bio: "", support_email: SUPPORT_FALLBACK, website_url: null };
const ROOT_ID = "vc-legal-page";
const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });

/** Tab title and description for a shop's page, matching what that storefront sells. */
export async function shopLegalMetadata(kind: LegalKind, requested?: string): Promise<Metadata> {
  const storeId = requested ?? STORE_ID;
  const [site, store] = await Promise.all([requested ? requestedPublishedSite(storeId).catch(() => null) : null, getStore(storeId).catch(() => null)]);
  if (!site) return {
    title: store ? { absolute: `${LEGAL_TITLES[kind]} | ${store.name}` } : LEGAL_TITLES[kind],
    description: legalDocument(kind, store?.support_email || SUPPORT_FALLBACK, store?.name).intro,
    ...(requested ? {} : { alternates: { canonical: legalPath(kind) } }),
  };
  const goods = await storefrontGoods(storeId, site);
  const doc = storefrontLegalDocument(kind, { store: site.name, support: store?.support_email || SUPPORT_FALLBACK, goods });
  return { title: doc.title, description: doc.intro };
}

/** With no `storeId` this is PodStore's first shop, whose policies sit under /shop. */
export async function LegalPage({ kind, storeId: requested }: { kind: LegalKind; storeId?: string }) {
  const storeId = requested ?? STORE_ID;
  // These pages must load even if the database doesn't (Meta and Stripe check them), so both reads fall back.
  const [store, products] = await Promise.all([getStore(storeId).catch(() => null), listProducts(true, "digital", storeId).catch(() => [])]);
  if (!store && storeId !== STORE_ID) notFound();
  const own = storeId === STORE_ID, home = own ? "/shop" : storePath(storeId);
  const support = store?.support_email || SUPPORT_FALLBACK;
  const doc = legalDocument(kind, support, store?.name);
  // Inside a published storefront the policies wear the store's own look (the storefront layout wraps this page).
  const site = requested && store ? await requestedPublishedSite(storeId).catch(() => null) : null;
  if (site) {
    // A storefront using the Pinterest tag says so in its privacy policy and offers the opt-out there.
    const pinterest = kind === "privacy" && site.id ? await pinterestForStorefront(storeId, site.id).catch(() => null) : null;
    const pinterestTag = !!pinterest?.tagId && site.checkoutEnabled !== false;
    const pixels = kind === "privacy" && site.id && site.checkoutEnabled !== false ? await storefrontPixels(storeId, site.id).catch(() => null) : null;
    const shown = kind === "privacy" ? await requestSiteProducts(storeId, true, await siteBaseForRequest(storeId)).catch(() => []) : [];
    const adPlatforms = siteAdPlatforms({ pixels, products: shown, pinterestTag });
    const pixelNames = adPlatforms.filter((name) => name !== "Pinterest");
    const goods = await storefrontGoods(storeId, site);
    // Digital products outside every storefront link here for their privacy choices, so it answers for them too.
    const forProducts = kind === "privacy" && !(await requestedStorefrontId()) && products.length > 0;
    const siteDoc = storefrontLegalDocument(kind, { store: site.name, support, goods, adPlatforms });
    if (pixelNames.length && kind === "privacy") siteDoc.sections.push({
      heading: `${pixelNames.join(" and ")} advertising`,
      paragraphs: [
        `${site.name} uses the ${pixelNames.join(" and the ")} pixel to measure its ads. When you visit, view a product, add something to your bag, check out or buy, your browser tells ${pixelNames.join(" and ")} which page or product it was and the order value, and they may connect that to an account you have with them.`,
        "We don't load these pixels if your browser sends Global Privacy Control, or after you opt out below. In the UK and EU we load them only after you agree.",
      ],
    });
    if (pinterestTag && kind === "privacy") siteDoc.sections.push({
      heading: "Pinterest advertising",
      paragraphs: [
        `${site.name} uses the Pinterest tag to measure its ads on Pinterest. When you visit, add something to your bag or check out, your browser tells Pinterest which page or product it was, and Pinterest may connect that to your Pinterest account if you have one. Pinterest's privacy policy explains how it uses this.`,
        pinterest.conversions ? "When you place an order after coming from Pinterest, we also send Pinterest the order's value, the products and a scrambled (hashed) form of your email address, name and delivery area, so it can count the sale once. We never send these in readable form." : "",
        "We don't load the Pinterest tag if your browser sends Global Privacy Control, or after you opt out below. In the UK and EU we load it only after you agree.",
      ].filter(Boolean),
    });
    return <SiteLegalPage site={site} kind={kind} doc={siteDoc} base={await siteBaseForRequest(storeId)} support={support} updated={dateFormat.format(new Date(siteDoc.updatedAt))} titles={storefrontLegalTitles(goods)}
      extraLink={kind === "privacy" ? { href: "#choices", label: "Your privacy choices" } : undefined}
      extra={kind === "privacy" ? <PrivacyChoices storeId={storeId} storefrontId={site.id ?? null} also={forProducts ? { storeId, storefrontId: null } : undefined} ads={adPlatforms} /> : null} />;
  }
  return (
    <div id={ROOT_ID} className={`vc ${monaSans.variable}`}>
      <PageEffects rootId={ROOT_ID} />
      <span className="vc-sentinel" data-top-sentinel aria-hidden="true" />
      <SiteHeader base={home} store={own ? undefined : store ?? undefined} nav={own} cta={false} />
      <main className="vc-wrap vc-legal">
        <Link className="vc-back" href={home}><ArrowLeft size={16} aria-hidden="true" /> {store?.name ?? "PodStore"}</Link>
        <div className="vc-legal-grid">
          <nav className="vc-legal-nav" aria-label="Help and policies">
            {LEGAL_KINDS.filter((other) => !own || other !== "data-deletion").map((other) => (
              <Link key={other} href={legalPath(other, storeId)} aria-current={other === kind ? "page" : undefined}>{LEGAL_TITLES[other]}</Link>
            ))}
          </nav>
          <article className="vc-legal-doc">
            <p className="vc-eyebrow">Last updated {dateFormat.format(new Date(LEGAL_UPDATED))}</p>
            <h1 className="vc-heading">{doc.title}</h1>
            <p className="vc-legal-intro">{doc.intro}</p>
            {doc.sections.map((section) => (
              <section key={section.heading}>
                <h2>{section.heading}</h2>
                {section.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
              </section>
            ))}
            {kind === "privacy" && <PrivacyChoices storeId={storeId} storefrontId={null} />}
          </article>
        </div>
      </main>
      <SiteFooter store={store ?? FALLBACK_STORE} products={products} support={support} base={home} />
      <StoreVisitor storeId={storeId} storefrontId={null} name={store?.name ?? "PodStore"} privacyHref={legalPath("privacy", storeId)} />
    </div>
  );
}
