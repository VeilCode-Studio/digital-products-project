import "server-only";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { getPublishedProductById } from "./catalog";
import { getSupabase } from "./supabase";
import { getEnv } from "./env";
import { STORE_ID } from "./store-config";
import { parseStorePage } from "./store-page";

// Product photos for emails. Inboxes fetch images through their own proxies and give up on slow or
// heavy ones, and Outlook can't show WebP, so emails never point at the original upload (a cover can be
// a 2 MB PNG). They get a small JPEG, made once per photo and cached at the edge (app/api/email-image).

/** Twice the size it is shown at in an email, for sharp screens. */
export const EMAIL_IMAGE_WIDTH = 320;
const MAX_SOURCE_BYTES = 15 * 1024 * 1024;

/**
 * The address of a product's email photo. `source` is the photo the store shows; its hash is in the
 * address, so a new photo gets a new address and a cached old one is never shown.
 */
export function emailImageUrl(productId: string, source: string) {
  const version = createHash("sha256").update(source).digest("hex").slice(0, 12);
  return new URL(`/api/email-image/${encodeURIComponent(productId)}/${version}`, getEnv().APP_URL).toString();
}

async function download(bucket: string, path: string) {
  const { data, error } = await getSupabase().storage.from(bucket).download(path);
  if (error || !data || data.size > MAX_SOURCE_BYTES) return null;
  return Buffer.from(await data.arrayBuffer());
}

/** The original photo of a published product: a digital product's cover, or a physical one's first photo. */
async function sourcePhoto(productId: string) {
  const product = await getPublishedProductById(productId);
  if (!product) return null;
  if (product.kind !== "physical") {
    if (!product.cover_path || !["image/png", "image/jpeg", "image/webp"].includes(product.cover_type ?? "")) return null;
    if (product.store_id !== STORE_ID && !product.cover_path.startsWith(`${product.store_id}/${product.id}/covers/`)) return null;
    return download(getEnv().SUPABASE_BUCKET, product.cover_path);
  }
  const storeId = product.store_id ?? STORE_ID;
  let path: string | null = null;
  try {
    const hero = parseStorePage(product.page, storeId, product.id).sections.find((section) => section.type === "hero");
    if (hero?.type === "hero") path = hero.data.media.find((item) => item.kind === "image")?.path ?? null;
  } catch {
    path = null;
  }
  if (!path) {
    const { data } = await getSupabase().from("product_variants").select("image_path").eq("store_id", storeId).eq("product_id", product.id)
      .eq("active", true).not("image_path", "is", null).order("position").limit(1);
    path = (data as { image_path: string | null }[] | null)?.[0]?.image_path ?? null;
  }
  if (!path || !path.startsWith(`${storeId}/${product.id}/`)) return null;
  return download("storefront", path);
}

/** A product's email photo as a small JPEG on white, or null when it has none. */
export async function emailImage(productId: string) {
  const original = await sourcePhoto(productId);
  if (!original) return null;
  try {
    return await sharp(original, { limitInputPixels: 50_000_000 })
      .rotate()
      .resize({ width: EMAIL_IMAGE_WIDTH, withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 80, progressive: true, mozjpeg: true })
      .toBuffer();
  } catch {
    return null;
  }
}
