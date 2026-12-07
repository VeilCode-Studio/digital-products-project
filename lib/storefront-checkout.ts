import "server-only";
import { getStorefrontRecord } from "./storefronts";
import { HttpError } from "./http";

/** Read the published setting on every payment path, before contacting Stripe. */
export async function requireStorefrontCheckout(storeId: string, storefrontId?: string | null) {
  if (!storefrontId) return;
  const row = await getStorefrontRecord(storeId, storefrontId);
  if (row?.site_published?.checkoutEnabled === false)
    throw new HttpError(409, "This is a showroom. Checkout is disabled.");
}
