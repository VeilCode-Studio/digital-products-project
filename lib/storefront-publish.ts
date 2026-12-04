import "server-only";
import type { CatalogProduct } from "./catalog.types";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";

/** A storefront product that stays hidden after publishing, and what it still needs. */
export type HeldProduct = { id: string; name: string; reason: string };

/**
 * A storefront's products go on sale with the storefront: publishing the storefront publishes each draft
 * product in its catalog, through the same checks as the product's own Publish button (files, shipping,
 * policies, payments). A product that fails them stays a draft, hidden from shoppers, and is reported.
 *
 * Products not yet claimed by the storefront are claimed first, so a product never goes live on its own.
 */
export async function publishStorefrontProducts(storeId: string, storefrontId: string, drafts: CatalogProduct[]) {
  const unclaimed = drafts.filter((product) => !product.storefront_id).map((product) => product.id);
  if (unclaimed.length) {
    const { error } = await getSupabase()
      .from("products")
      .update({ storefront_id: storefrontId })
      .eq("store_id", storeId)
      .in("id", unclaimed)
      .is("storefront_id", null);
    if (error) throw new HttpError(503, "Your storefront's products could not be prepared. Try again.");
  }
  const published: string[] = [];
  const held: HeldProduct[] = [];
  for (const product of drafts) {
    try {
      if (product.kind === "physical") {
        const [{ editableStore }, { saveStore }] = await Promise.all([import("./mcp/stores"), import("./manage-stores")]);
        const { document } = await editableStore(product.id, storeId);
        await saveStore({ ...document, status: "published" }, storeId);
      } else {
        const [{ publishDigitalProduct }, { getCatalogProduct }] = await Promise.all([import("./mcp/digital"), import("./catalog")]);
        // Read it again: claiming it above may have moved its revision on.
        const current = await getCatalogProduct(product.id, storeId);
        if (!current) throw new HttpError(404, "This product no longer exists.");
        await publishDigitalProduct(current, storeId);
      }
      published.push(product.id);
    } catch (error) {
      // Anything but a readiness problem (a lost connection, a conflict) stops the publish.
      if (!(error instanceof HttpError) || error.status >= 500) throw error;
      held.push({ id: product.id, name: product.name, reason: error.message });
    }
  }
  return { published, held };
}
