import "server-only";
import { getSupabase } from "./supabase";
import { storefrontMediaBase, type Storefront } from "./storefront";

// Product photos for shopping feeds and search engines, on the shop's own address. File storage marks
// every file "x-robots-tag: none", which asks search engines not to list it, so feeds and product data
// point here instead (app/product-photos). The path mirrors the stored one, and a stored file never
// changes, so a new photo has a new address. It is outside /api because robots.txt closes that.

const PHOTO = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/([A-Za-z0-9_-]{1,100})\/media\/[A-Za-z0-9_-]{1,100}\.(?:jpe?g|png|webp|avif|gif)$/;

/** A stored product photo's address on the shop that `shopUrl` belongs to. */
export function productPhotoUrl(path: string, shopUrl: string) {
  return PHOTO.test(path) ? `${new URL(shopUrl).origin}/product-photos/${path}` : storefrontMediaBase() + path;
}

/** A product page's photos: its gallery, then its options' own photos, for products that only have those. */
export function pagePhotos(store: Pick<Storefront, "page" | "variants" | "product">) {
  const hero = store.page.sections.find((section) => section.type === "hero");
  const gallery = hero?.type === "hero" ? hero.data.media.filter((item) => item.kind === "image").map((item) => ({ path: item.path, alt: item.alt })) : [];
  const own = store.variants.flatMap((variant) => (variant.image ? [{ path: variant.image, alt: "" }] : []));
  return [...gallery, ...own]
    .filter((photo, index, all) => all.findIndex((other) => other.path === photo.path) === index)
    .map((photo) => ({ ...photo, alt: photo.alt || store.product.name }));
}

/** The stored photo, or null when the address isn't a photo of a published product. */
export async function publishedPhoto(path: string) {
  const match = PHOTO.exec(path);
  if (!match) return null;
  const { data, error } = await getSupabase().from("products").select("id")
    .eq("id", match[2]).eq("store_id", match[1]).eq("kind", "physical").eq("status", "published").is("deleted_at", null).maybeSingle();
  if (error) throw new Error("Could not check the photo's product");
  if (!data) return null;
  const file = await fetch(storefrontMediaBase() + path, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(20_000) });
  // Storage answers 400 for a missing file.
  if (file.status === 400 || file.status === 404) return null;
  if (!file.ok || !file.body) throw new Error("Could not read the photo");
  return file.headers.get("content-type")?.startsWith("image/") ? file : null;
}
