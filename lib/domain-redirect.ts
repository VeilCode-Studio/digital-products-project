import "server-only";
import { getEnv } from "./env";
import { primaryDomain } from "./domains";
import { domainPath, storefrontPath } from "./domain-rules";
import { publicSiteUrl } from "./site-domains";
import { domainWord, siteDomainPath, AFFILIATE_LINK } from "./site-domain-rules";
import { storePath } from "./storefront-paths";
import type { CatalogProduct } from "./catalog.types";

// Old domains (role "previous") and ones still being set up ("next") don't show the store: they send every page to
// the same page at the store's current address. Requests under /api still answer where they are, so a page or
// checkout somebody already had open carries on working.

/** What a domain opens: a storefront, or one product's own store. */
export type Moved = { storeId: string; storefrontId: string } | { product: CatalogProduct };

/** Parameters that carry a shopper's credit for a link or an affiliate to the new address, where they become cookies again. */
export const CARRIED = [
  { cookie: "pod_link", value: /^[a-z0-9-]{2,32}(\.[0-9a-f]{8})?$/ },
  { cookie: "pod_via", value: /^[a-z0-9-]{3,32}$/ },
] as const;

const under = (path: string, prefix: string) => (prefix && (path === prefix || path.startsWith(`${prefix}/`)) ? path.slice(prefix.length) || "/" : path);

/**
 * The same page at the store's current address. "here" when the old domain has to answer itself (a short or affiliate
 * link while the store is on PodStore's address, where another merchant may have the same word), null when there is no such page.
 */
export async function movedTo(target: Moved, path: string, search: URLSearchParams): Promise<URL | "here" | null> {
  const base = "product" in target ? await productBase(target.product) : await publicSiteUrl(target.storeId, target.storefrontId);
  const own = new URL(base).hostname !== new URL(getEnv().APP_URL).hostname;
  let page: string;
  if ("product" in target) {
    const { product } = target, rest = under(under(path, storefrontPath(product)), storePath(product.store_id));
    // Another product's page, linked from this one, has an address of its own on PodStore.
    const other = !own && /^\/(?:shops\/[0-9a-f-]{36}\/)?(p|s)\/[a-z0-9-]+$/.test(rest);
    if (!own && !other && !domainPath(rest, product)) return domainWord(rest) ? "here" : null;
    if (!own && AFFILIATE_LINK.test(rest)) return "here";
    page = own ? base + rest : other ? rest : domainPath(rest, product)!;
  } else {
    const rest = under(under(path, `/sites/${target.storefrontId}`), `/shops/${target.storeId}`);
    if (!own && !siteDomainPath(rest, target.storeId)) return domainWord(rest) ? "here" : null;
    if (!own && AFFILIATE_LINK.test(rest)) return "here";
    page = base + (rest === "/" ? "" : rest);
  }
  const url = new URL(page, getEnv().APP_URL);
  for (const [key, value] of search) if (key !== "_rsc") url.searchParams.append(key, value);
  return url;
}
async function productBase(product: CatalogProduct) {
  const domain = await primaryDomain(product.id, product.store_id);
  return domain ? `https://${domain.hostname}` : getEnv().APP_URL.replace(/\/$/, "");
}
