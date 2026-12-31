import "server-only";
import { getSupabase } from "./supabase";

/**
 * The pages of a workspace's products that are sold outside every storefront, as "s/<slug>" or "p/<slug>". Shown inside
 * the storefront's frame, they still count visits and ask about privacy for their own store.
 */
export async function ownPages(storeId: string): Promise<string[]> {
  const { data, error } = await getSupabase().from("products").select("kind, slug")
    .eq("store_id", storeId).is("storefront_id", null).eq("status", "published").is("deleted_at", null);
  if (error) { console.error("Own product pages unavailable", error.message); return []; }
  return (data ?? []).map(({ kind, slug }) => `${kind === "physical" ? "s" : "p"}/${slug}`);
}
