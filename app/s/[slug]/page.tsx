import { pagePhotos } from "@/lib/product-photos";
import type { Metadata } from "next";
import { STORE_ID } from "@/lib/store-config";
import { productPath } from "@/lib/storefront-paths";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getStorefront, type Storefront } from "@/lib/storefront";
import { StoreFrame } from "@/components/storefront/store-frame";
import { heroOf, PhysicalProductView, wantsRelated, type RelatedCatalog } from "@/components/storefront/physical-product-view";
import { previewPath, signInForPreview } from "@/lib/preview-access";
import { publicProductUrl } from "@/lib/domains";
import { getEnv } from "@/lib/env";
import { storefrontName } from "@/lib/storefront-seo";
import { copyFor, usDestination } from "@/lib/shipping-copy";
import { snippet } from "@/lib/seo";
import { GOOGLE_FILE } from "@/lib/seo-settings";
import { searchConsoleCode } from "@/lib/search-console";
import { shopperApps } from "@/lib/workspace-apps";
import { siteProducts } from "@/lib/site-products";
import { siteBaseForRequest } from "@/lib/site-domains";
import { requestedPublishedSite } from "@/lib/storefront-request";
import { productsForSite } from "@/lib/store-site";
import { getStorefrontRecord } from "@/lib/storefronts";
import { ownerUser } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import "./storefront.css";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string; storeId?: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

// Shared by generateMetadata and the page so a request loads the store once.
const loadStore = cache((slug: string, preview: boolean, unsaved: boolean, storeId: string) => getStorefront(slug, { preview, unsaved }, storeId));
async function load({ params, searchParams }: Params) {
  const [{ slug, storeId = STORE_ID }, query] = await Promise.all([params, searchParams]);
  return { store: await loadStore(slug, query.preview === "1", query.preview === "1" && query.draft === "1", storeId), query };
}

export async function generateMetadata(props: Params): Promise<Metadata> {
  const { store } = await load(props);
  if (!store) return { title: "Store not found" };
  const [canonical, apps, storefrontBrand, consoleCode] = await Promise.all([
    publicProductUrl({ ...store.product, kind: "physical" }),
    store.product.store_id ? shopperApps(store.product.store_id) : null,
    storefrontName(store.product.store_id, store.product.storefront_id),
    store.product.store_id && !store.product.storefront_id ? searchConsoleCode(store.product.store_id, store.product.id).catch(() => null) : null,
  ]);
  // The owner's own search settings apply while the workspace has the Search & SEO app.
  const seoApp = apps?.includes("seo");
  const seo = seoApp ? store.page.seo : undefined;
  // A standalone store's Google Search Console tag; storefront products carry their storefront's.
  const google = [...new Set([seoApp && !store.product.storefront_id ? store.page.googleVerification : null, consoleCode])].filter((code): code is string => !!code && !GOOGLE_FILE.test(code));
  const photo = pagePhotos(store)[0];
  const image = seo?.image ? { url: store.mediaBase + seo.image, alt: store.product.name } : photo ? { url: store.mediaBase + photo.path, alt: photo.alt } : null;
  // A storefront product carries its storefront's name; a standalone store its own brand's.
  const brand = storefrontBrand ?? store.brand.name;
  const title = seo?.title || (!brand || brand === store.product.name ? store.product.name : `${store.product.name} | ${brand}`);
  // A delivery price typed there is left out once it isn't this product's.
  const current = (text: string | null | undefined) => (text && store.delivery ? copyFor(text, usDestination(store.delivery)) : text);
  const description = current(seo?.description) || snippet(current(store.product.tagline) || current(heroOf(store)?.data.subheadline) || store.product.description) || undefined;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical },
    openGraph: { type: "website", siteName: brand || undefined, title, description, url: canonical, images: image ? [image] : undefined },
    twitter: { card: image ? "summary_large_image" : "summary", title, description },
    ...(store.product.draft ? { robots: { index: false, follow: false } } : seo?.hidden ? { robots: { index: false, follow: true } } : {}),
    ...(google.length ? { verification: { google } } : {}),
  };
}

export default async function StorePage(props: Params) {
  const { store, query } = await load(props);
  if (!store) {
    // A signed-out owner opening a draft preview signs in first instead of seeing a 404.
    if (query.preview === "1") await signInForPreview(previewPath(productPath({ store_id: (await props.params).storeId, kind: "physical", slug: (await props.params).slug }), query));
    notFound();
  }
  const hero = heroOf(store);
  if (!hero || !store.variants.length) {
    if (!store.product.draft) notFound();
    // The owner's preview of an unfinished draft says what's missing instead of a not-found page.
    return (
      <StoreFrame store={store}>
        <main className="st-section st-thanks">
          <div className="st-shell narrow">
            <p className="st-eyebrow">Draft preview</p>
            <h1 className="st-display">Almost there.</h1>
            <p className="st-lede">{!hero ? "Add the Hero and buy box section" : "Add at least one variant for sale with a price"}, then save to see your store here.</p>
          </div>
        </main>
      </StoreFrame>
    );
  }

  return await PhysicalProductView({ store, linkedReview: query.review, cancelled: query.checkout === "cancelled", variant: typeof query.variant === "string" ? query.variant : undefined, studio: query.preview === "1" && query.studio === "1", related: wantsRelated(store) ? liveRelatedCatalog(store, query.preview === "1") : null });
}

/**
 * What a Related products section may suggest. A storefront product suggests published products from the
 * same storefront, with its collections; a standalone store suggests the workspace's other standalone stores.
 */
async function liveRelatedCatalog(store: Storefront, previewing: boolean): Promise<RelatedCatalog | null> {
  const storeId = store.product.store_id ?? STORE_ID;
  try {
    if (store.product.storefront_id) {
      const site = await requestedPublishedSite(storeId);
      if (!site || site.id !== store.product.storefront_id)
        return previewing ? await ownerDraftCatalog(storeId, store.product.storefront_id) : null;
      const products = productsForSite(site, await siteProducts(storeId, true, await siteBaseForRequest(storeId), site));
      return { products: products.filter((product) => !product.draft), collections: site.collections };
    }
    const origin = getEnv().APP_URL;
    const products = (await siteProducts(storeId, true)).filter((product) => !product.draft && !product.storefrontId)
      .map((product) => ({ ...product, href: origin + productPath({ store_id: storeId, kind: product.kind, slug: product.slug }) }));
    return { products, collections: [] };
  } catch (cause) {
    // Suggestions are extra: a failure to load them never takes the product page down.
    console.error("Related products unavailable", { productId: store.product.id, cause: cause instanceof Error ? cause.message : cause });
    return null;
  }
}

/**
 * The owner previewing a product of a storefront that isn't published yet sees suggestions from the draft
 * storefront, drafts included, so the section can be designed before launch. Nobody else gets this.
 */
async function ownerDraftCatalog(storeId: string, storefrontId: string): Promise<RelatedCatalog | null> {
  const user = await ownerUser();
  if (!user || (await workspaceForUser(user.id)).storeId !== storeId) return null;
  const site = (await getStorefrontRecord(storeId, storefrontId))?.site_draft;
  if (!site) return null;
  const products = productsForSite(site, await siteProducts(storeId, false, `/sites/${storefrontId}`, site))
    .map((product) => ({ ...product, href: `${product.href}?preview=1` }));
  return { products, collections: site.collections };
}
