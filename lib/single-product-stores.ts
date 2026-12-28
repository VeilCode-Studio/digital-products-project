import "server-only";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";

/** The workspace's physical single-product stores, by their brand's name, with the address shoppers use. */
export async function singleProductStores(storeId: string) {
  const { data, error } = await getSupabase().from("products").select("id,store_id,storefront_id,slug,kind,name,status,brand")
    .eq("store_id", storeId).eq("kind", "physical").is("storefront_id", null).is("deleted_at", null).order("created_at", { ascending: true }).limit(100);
  if (error) throw new HttpError(503, "Your single-product stores couldn't be loaded.");
  const [{ publicProductUrl }, { parseBrand }] = await Promise.all([import("./domains"), import("./store-themes")]);
  const rows = (data ?? []) as { id: string; store_id: string; storefront_id: null; slug: string; kind: "physical"; name: string; status: string; brand: unknown }[];
  return Promise.all(rows.map(async (row) => {
    let name = row.name;
    try { name = parseBrand(row.brand, row.store_id, row.id).name || row.name; } catch { /* the product name stands in */ }
    return { id: row.id, name, productName: row.name, published: row.status === "published", url: await publicProductUrl(row) };
  }));
}
