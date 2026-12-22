import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { publishedSite } from "./storefronts";
import { siteProducts } from "./site-products";
export const requestedStorefrontId = cache(async function requestedStorefrontId() {
  return (await headers()).get("x-veilcode-storefront-id") || undefined;
});
export const requestedPublishedSite = cache(async function requestedPublishedSite(storeId: string) {
  return publishedSite(storeId, await requestedStorefrontId());
});
export const requestSiteProducts = cache(async function requestSiteProducts(
  storeId: string,
  published = true,
  base?: string,
) {
  const site = await requestedPublishedSite(storeId);
  return site ? siteProducts(storeId, published, base, site) : [];
});
