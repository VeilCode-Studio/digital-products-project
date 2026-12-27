import "server-only";
import { getPublishedProductById } from "./catalog";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { soldOut } from "./stock";
import { STORE_UUID } from "./storefront-paths";
import { publishedSite } from "./store-sites";

/**
 * The moment a shopper presses Add on the bag offer: is it still offered, published and in stock, and
 * what does it cost now? The page may have been open for hours. Reads only; checkout prices the order again.
 */
export async function checkBagOffer(storeId: unknown, storefrontId: unknown, productId: unknown, variantId: unknown) {
  if (typeof storeId !== "string" || !STORE_UUID.test(storeId) ||
      (storefrontId !== undefined && (typeof storefrontId !== "string" || !STORE_UUID.test(storefrontId))) ||
      typeof productId !== "string" ||
      (variantId !== null && (typeof variantId !== "string" || !STORE_UUID.test(variantId))))
    throw new HttpError(400, "Refresh the page and try again.");
  const gone = () => new HttpError(409, "This offer is no longer available.");
  const site = await publishedSite(storeId, storefrontId as string | undefined);
  if (!site || site.bagOffer?.productId !== productId || !site.productIds.includes(productId)) throw gone();
  const product = await getPublishedProductById(productId);
  if (!product || product.store_id !== storeId || (product.storefront_id ?? undefined) !== site.id) throw gone();
  if (product.kind === "digital") {
    if (variantId !== null || !product.price_amount) throw gone();
    return { price: product.price_amount };
  }
  if (!variantId) throw new HttpError(400, "Choose an option first.");
  const { data: variant, error } = await getSupabase().from("product_variants").select("*")
    .eq("id", variantId).eq("product_id", productId).eq("store_id", storeId).eq("active", true).maybeSingle();
  if (error) throw new HttpError(503, "We couldn't add this just now. Please try again.");
  if (!variant) throw new HttpError(409, "That option is no longer available.");
  if (soldOut(variant)) throw new HttpError(409, "That option just sold out.");
  return { price: variant.price_amount };
}
