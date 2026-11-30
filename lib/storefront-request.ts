import "server-only";
import { headers } from "next/headers";
import { publishedSite } from "./storefronts";
import { siteProducts } from "./site-products";
export async function requestedStorefrontId() {
  return (await headers()).get("x-veilcode-storefront-id") || undefined;
}
export async function requestedPublishedSite(storeId: string) {
  return publishedSite(storeId, await requestedStorefrontId());
}
export async function requestSiteProducts(
  storeId: string,
  published = true,
  base?: string,
) {
  const site = await requestedPublishedSite(storeId);
  return site ? siteProducts(storeId, published, base, site) : [];
}
