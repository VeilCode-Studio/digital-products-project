import "server-only";
import { cache } from "react";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { STORE_UUID } from "./storefront-paths";
import { BrandError, parseMetaPixelId, parseTikTokPixelId } from "./store-themes";

export type StorefrontPixels = { tiktokPixelId: string | null; metaPixelId: string | null };
const NONE: StorefrontPixels = { tiktokPixelId: null, metaPixelId: null };

/** A storefront's TikTok and Meta pixels; none when the storefront is unknown or the read fails. */
export const storefrontPixels = cache(async (storeId: string, storefrontId: string | null | undefined): Promise<StorefrontPixels> => {
  if (!storefrontId || !STORE_UUID.test(storefrontId)) return NONE;
  const { data, error } = await getSupabase().from("storefronts").select("tiktok_pixel_id, meta_pixel_id")
    .eq("store_id", storeId).eq("id", storefrontId).is("deleted_at", null).maybeSingle();
  if (error || !data) return NONE;
  const row = data as { tiktok_pixel_id: string | null; meta_pixel_id: string | null };
  return { tiktokPixelId: row.tiktok_pixel_id, metaPixelId: row.meta_pixel_id };
});

/** Every ad company a storefront's pages can report to: its own pixels, its Pinterest tag, and any product's own pixel. */
export function siteAdPlatforms({ pixels, products, pinterestTag }: { pixels: StorefrontPixels | null; products: { adPlatforms?: string[] }[]; pinterestTag: boolean }) {
  const names = new Set([pixels?.tiktokPixelId ? "TikTok" : "", pixels?.metaPixelId ? "Meta" : "", ...products.flatMap((product) => product.adPlatforms ?? []), pinterestTag ? "Pinterest" : ""]);
  return ["TikTok", "Meta", "Pinterest"].filter((name) => names.has(name));
}

/** Sets or clears one pixel on one of the workspace's storefronts. */
export async function saveStorefrontPixel(body: Record<string, unknown>, storeId: string) {
  const storefrontId = typeof body.storefrontId === "string" ? body.storefrontId : "";
  if (!STORE_UUID.test(storefrontId)) throw new HttpError(400, "Choose a storefront.");
  if (body.channel !== "tiktok" && body.channel !== "meta") throw new HttpError(400, "Choose TikTok or Meta.");
  let id: string | null;
  try { id = body.channel === "tiktok" ? parseTikTokPixelId(body.pixelId) : parseMetaPixelId(body.pixelId); }
  catch (cause) { throw new HttpError(400, cause instanceof BrandError ? cause.message : "That pixel ID isn't valid."); }
  const change = body.channel === "tiktok" ? { tiktok_pixel_id: id } : { meta_pixel_id: id };
  const { data, error } = await getSupabase().from("storefronts").update(change)
    .eq("store_id", storeId).eq("id", storefrontId).is("deleted_at", null).select("id");
  if (error) throw new HttpError(503, "The pixel couldn't be saved. Please try again.");
  if (!data?.length) throw new HttpError(404, "Storefront not found.");
  return { pixelId: id };
}
