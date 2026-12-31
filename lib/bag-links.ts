import "server-only";
import { publicSiteUrl } from "./site-domains";
import type { Checkout } from "./catalog.types";

/** The link that refills the bag: the storefront's shop page with the checkout to restore. */
export async function restoreLink(checkout: Pick<Checkout, "id" | "store_id" | "cart_snapshot">) {
  const base = await publicSiteUrl(checkout.store_id, checkout.cart_snapshot?.storefrontId);
  return `${base}/shop?bag=${checkout.id}`;
}
