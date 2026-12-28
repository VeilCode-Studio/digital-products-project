import "server-only";
import { listProducts } from "./catalog";
import { HttpError } from "./http";
import { listStorefronts } from "./storefronts";
import type { SaleScope } from "./sales-shared";

/** Reads what a code or a sale works on, refusing anything that isn't in this workspace's own storefront. */
export async function parseScope(body: Record<string, unknown>, storeId: string) {
  const scope: SaleScope = body.scope === "collection" ? "collection" : body.scope === "products" ? "products" : "storefront";
  const storefront = (await listStorefronts(storeId)).find((row) => row.id === body.storefrontId);
  if (!storefront) throw new HttpError(400, "Choose one of your storefronts.");
  const target = { scope, storefront_id: storefront.id, collection_id: null as string | null, product_ids: [] as string[] };
  if (scope === "collection") {
    const known = [...(storefront.site_draft?.collections ?? []), ...(storefront.site_published?.collections ?? [])];
    const collection = known.find((entry) => entry.id === body.collectionId);
    if (!collection) throw new HttpError(400, "Choose one of this storefront's collections.");
    target.collection_id = collection.id;
  }
  if (scope === "products") {
    const ids = [...new Set(Array.isArray(body.productIds) ? body.productIds.filter((id): id is string => typeof id === "string") : [])];
    if (!ids.length) throw new HttpError(400, "Choose at least one product.");
    if (ids.length > 100) throw new HttpError(400, "Choose up to 100 products, or a collection.");
    const own = new Set((await listProducts(false, undefined, storeId)).filter((product) => product.storefront_id === storefront.id).map((product) => product.id));
    if (ids.some((id) => !own.has(id))) throw new HttpError(400, "Choose products from this storefront.");
    target.product_ids = ids;
  }
  return { ...target, storefront };
}
