import "server-only";
import { cache } from "react";
import { getSupabase } from "./supabase";

export type SearchConsoleSite = { store_id: string; place: string; code: string | null; website: string | null; confirmed_at: string | null; updated_at: string };

/**
 * The Search Console code saved in Channels for a storefront or single-product store: an HTML tag's code or an HTML
 * file's name. Shown on the store's home page straight away, with nothing to publish. Kept small and apart from
 * lib/channels.ts because shopper pages load it; a failed read never breaks a page.
 */
export const searchConsoleCode = cache(async function searchConsoleCode(storeId: string, place: string): Promise<string | null> {
  const { data, error } = await getSupabase().from("search_console_sites").select("code").eq("store_id", storeId).eq("place", place).maybeSingle();
  return error ? null : (data as { code: string | null } | null)?.code ?? null;
});
