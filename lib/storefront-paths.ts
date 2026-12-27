import { STORE_ID } from "./store-config";

export const STORE_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Existing URLs stay with the original store. Independent stores have an immutable namespace. */
export function storePath(storeId = STORE_ID) {
  if (!STORE_UUID.test(storeId))
    throw new Error("Invalid storefront identifier");
  return storeId === STORE_ID ? "" : `/shops/${storeId}`;
}
/** A shop's own policy page. PodStore's first shop keeps its policies beside it, at /shop; /privacy and the rest are the platform's. */
export function legalPath(kind: string, storeId = STORE_ID) {
  return storeId === STORE_ID && kind !== "data-deletion" ? `/shop/${kind}` : `${storePath(storeId)}/${kind}`;
}
export function productPath(product: {
  store_id?: string;
  storefront_id?: string | null;
  kind?: string;
  slug: string;
}) {
  if (product.storefront_id && STORE_UUID.test(product.storefront_id))
    return `/sites/${product.storefront_id}/${product.kind === "physical" ? "s" : "p"}/${encodeURIComponent(product.slug)}`;
  return `${storePath(product.store_id)}/${product.kind === "physical" ? "s" : "p"}/${encodeURIComponent(product.slug)}`;
}
