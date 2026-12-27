import "server-only";
import { cache } from "react";
import { getSupabase } from "./supabase";
import { shopperApps } from "./workspace-apps";

/**
 * The code Google checks to confirm the merchant owns this storefront's address, saved in the Google Merchant
 * Center app and shown while the app is installed: an HTML tag's code (lib/storefront-seo.ts) or an HTML file's
 * name (proxy.ts). Kept apart from lib/google-merchant.ts so shopper pages never load the connection code.
 */
export const merchantVerifyCode = cache(async function merchantVerifyCode(storeId: string, storefrontId: string): Promise<string | null> {
  if (!(await shopperApps(storeId)).includes("google_merchant")) return null;
  const { data } = await getSupabase().from("google_merchant_storefronts").select("verify_code").eq("store_id", storeId).eq("storefront_id", storefrontId).maybeSingle();
  return (data as { verify_code: string | null } | null)?.verify_code ?? null;
});
