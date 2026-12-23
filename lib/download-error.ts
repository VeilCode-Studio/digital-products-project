import "server-only";
import { getEnv } from "./env";
import { STORE_UUID } from "./storefront-paths";

/** The page for a used-up or expired download link, in the look of the shop the link names. */
export function downloadErrorUrl(shop: string | null) {
  const url = new URL("/download-error", getEnv().APP_URL);
  if (shop && STORE_UUID.test(shop)) url.searchParams.set("shop", shop);
  return url.toString();
}
