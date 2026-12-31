import type { StoreSite } from "./store-site";
import { siteDomainPath } from "./site-domain-rules";

// Addresses a store doesn't have. The proxy (proxy.ts) sends them to a path no page answers, so Next.js gives a real
// 404 status, and app/global-not-found.tsx draws the store's own page from the header below. A page that finds out
// for itself while it's already being sent (app/loading.tsx) can no longer change its status, so the proxy looks first.

/** Whose "page not found" to draw. Set by the proxy only: a copy sent by a browser is removed. */
export const MISSING_HEADER = "x-veilcode-missing";
export const MISSING_PATH = "/page-not-found/store";

export type Missing = { storeId: string; /** A single-product store's address name. */ slug?: string };
export const missingValue = ({ storeId, slug }: Missing) => (slug ? `${storeId}/${slug}` : storeId);
export function readMissing(value: string | null): Missing | null {
  const match = /^([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})(?:\/([a-z0-9-]{1,120}))?$/i.exec(value ?? "");
  return match ? { storeId: match[1], ...(match[2] ? { slug: match[2] } : {}) } : null;
}

/** Whether a wrong address was meant for a person. Files and data requests keep their short plain answer. */
export const readsAsPage = (path: string) => !/^\/(?:api|_next)(?:\/|$)/.test(path) && !/\.[a-z0-9]{1,8}$/i.test(path);

/** A storefront address with a page behind it, whatever is published: the paths under app/shops/[storeId]. */
export const siteRouteExists = (path: string, storeId: string) => path === "" || path === "/" || path === "/thank-you" || path === "/sitemap.xml"
  || /^\/s\/[a-z0-9-]+\/sitemap\.xml$/.test(path) || siteDomainPath(path, storeId) !== null;
/** The pages under a single-product store's own address. */
export const storeRouteExists = (rest: string) => /^\/(?:thank-you|cancel|sitemap\.xml|policies\/[a-z-]+)$/.test(rest);

/** Which part of the published storefront decides whether this address exists. Null when it always does. */
export function dependsOn(path: string): { kind: "collection" | "page" | "gift-card" | "product"; slug: string } | null {
  if (path === "/gift-card") return { kind: "gift-card", slug: "" };
  const match = /^\/(collections|pages|s|p)\/([a-z0-9-]+)$/.exec(path);
  return match ? { kind: match[1] === "collections" ? "collection" : match[1] === "pages" ? "page" : "product", slug: match[2] } : null;
}

type Shown = Pick<StoreSite, "mode" | "collections" | "pages" | "productIds" | "heroProductId" | "giftCards">;
/** `product`: the storefront's product with that address, null when it has none. */
export function siteShows(site: Shown, path: string, product: { id: string; status: string } | null | undefined): boolean {
  const wanted = dependsOn(path);
  if (!wanted) return true;
  if (wanted.kind === "collection") return !!site.collections?.some((entry) => entry.slug === wanted.slug);
  if (wanted.kind === "page") return !!site.pages?.some((entry) => entry.slug === wanted.slug);
  if (wanted.kind === "gift-card") return !!site.giftCards?.enabled;
  return !!product && product.status === "published" && !!site.productIds?.includes(product.id) && (site.mode !== "spotlight" || site.heroProductId === product.id);
}
