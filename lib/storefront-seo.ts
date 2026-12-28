import "server-only";
import type { Metadata } from "next";
import { publicSiteUrl } from "./site-domains";
import { requestedStorefrontId } from "./storefront-request";
import { merchantVerifyCode } from "./google-merchant-verify";
import { searchConsoleCode } from "./search-console";
import { siteMediaSrc, type StoreSite } from "./store-site";
import { breadcrumbLd, snippet } from "./seo";
import { GOOGLE_FILE, type SeoSettings } from "./seo-settings";

// What search engines read on a storefront's own pages (home, shop, collections, content pages).
// Each page names one canonical address: the storefront's custom domain when it has one, otherwise
// its /sites/<id> address, so the same page reached at /shops/<workspace>, /sites/<id> or the domain
// counts once. Titles get the brand from the layout's "%s | Brand" template.

/** The storefront's public address for this request, without a trailing slash. */
export async function storefrontUrl(storeId: string) {
  return (await publicSiteUrl(storeId, await requestedStorefrontId())).replace(/\/$/, "");
}

/** A site photo (stored path or URL) as an absolute URL on the storefront's own address. */
export function siteImageUrl(path: string | null | undefined, base: string) {
  if (!path) return null;
  if (/^https:\/\//.test(path)) return path;
  return new URL(path.startsWith("/") ? path : siteMediaSrc(path), base).toString();
}

export async function storefrontMetadata(
  storeId: string,
  site: StoreSite,
  page: {
    /** Below the storefront's address, e.g. "/collections/sofas"; "" for the home page. */
    path: string;
    /** Plain text gets " | Brand" from the layout; `absolute` is used as is. */
    title: string | { absolute: string };
    description?: string | null;
    image?: string | null;
    /** The owner's own settings for this page; they win over the automatic text. */
    seo?: SeoSettings;
  },
): Promise<Metadata> {
  const base = await storefrontUrl(storeId);
  const canonical = `${base}${page.path}` || base;
  // Google checks the home page only: the codes from the studio, the Google Merchant Center app and Channels.
  const storefrontId = page.path ? null : await requestedStorefrontId();
  const [merchantCode, consoleCode] = storefrontId ? await Promise.all([merchantVerifyCode(storeId, storefrontId).catch(() => null), searchConsoleCode(storeId, storefrontId).catch(() => null)]) : [null, null];
  const googleCodes = [...new Set([site.googleVerification, merchantCode, consoleCode])].filter((code): code is string => !!code && !GOOGLE_FILE.test(code));
  const seo = page.seo;
  const title = seo?.title ? { absolute: seo.title } : page.title;
  const description = (seo?.description ?? snippet(page.description || site.description)) || undefined;
  const image = siteImageUrl(seo?.image ?? page.image ?? site.heroImagePath ?? site.logoPath, `${base}/`);
  const shareTitle = typeof title === "string" ? `${title} | ${site.name}` : title.absolute;
  return {
    title,
    description,
    alternates: { canonical },
    // Hidden pages stay reachable and their links are still followed; they just aren't listed.
    ...(seo?.hidden ? { robots: { index: false, follow: true } } : {}),
    // Search Console reads the tag to confirm the owner controls this address (the file kind is
    // answered by proxy.ts instead).
    ...(googleCodes.length ? { verification: { google: googleCodes.length > 1 ? googleCodes : googleCodes[0] } } : {}),
    openGraph: {
      type: "website",
      siteName: site.name,
      title: shareTitle,
      description,
      url: canonical,
      ...(image ? { images: [{ url: image, alt: site.name }] } : {}),
    },
    twitter: { card: image ? "summary_large_image" : "summary", title: shareTitle, description },
  };
}

/**
 * "Brand › Collection › Product" for a product sold on a storefront: the first collection that holds
 * it, when there is one. Standalone stores are a single page, so they get none.
 */
export async function productBreadcrumb(product: { id: string; name: string; store_id?: string; storefront_id?: string | null }, canonical: string) {
  if (!product.store_id || !product.storefront_id) return null;
  const { publishedSite } = await import("./storefronts");
  const site = await publishedSite(product.store_id, product.storefront_id).catch(() => null);
  if (!site) return null;
  const base = (await publicSiteUrl(product.store_id, product.storefront_id)).replace(/\/$/, "");
  const collection = site.collections.find((c) => c.productIds.includes(product.id));
  return breadcrumbLd([
    { name: site.name, url: base },
    ...(collection ? [{ name: collection.name, url: `${base}/collections/${collection.slug}` }] : []),
    { name: product.name, url: canonical },
  ]);
}

/** A storefront's name, for titles like "Linen shirt | Brand" on its product pages. */
export async function storefrontName(storeId: string | undefined, storefrontId: string | null | undefined) {
  if (!storeId || !storefrontId) return null;
  const { publishedSite } = await import("./storefronts");
  return (await publishedSite(storeId, storefrontId).catch(() => null))?.name ?? null;
}
