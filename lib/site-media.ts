import "server-only";
import { randomUUID } from "node:crypto";
import { HttpError } from "./http";
import { getSupabase } from "./supabase";
import { sniffMedia } from "./store-media";
export async function saveSiteImage(storeId: string, bytes: Uint8Array) {
  const { requireFeature } = await import("./platform-features");
  await requireFeature("storefronts");
  if (!bytes.length || bytes.length > 4 * 1024 * 1024)
    throw new HttpError(400, "Choose an image smaller than 4 MB.");
  const extension = (["jpg", "png", "webp", "avif"] as const).find((e) =>
    sniffMedia(bytes, e),
  );
  if (!extension)
    throw new HttpError(400, "Choose a valid JPG, PNG, WebP or AVIF image.");
  const path = `${storeId}/site/${randomUUID()}.${extension}`;
  const saved = await getSupabase()
    .storage.from("storefront")
    .upload(path, bytes, {
      contentType: extension === "jpg" ? "image/jpeg" : `image/${extension}`,
      cacheControl: "31536000",
      upsert: false,
    });
  if (saved.error)
    throw new HttpError(503, "Your image could not be uploaded.");
  return { path };
}
