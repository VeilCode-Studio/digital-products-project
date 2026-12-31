import "server-only";
import { listProducts } from "./catalog";
import { soldOut } from "./stock";
import { getSupabase } from "./supabase";
import { parseStorePage } from "./store-page";
import { storefrontMediaBase, variantLabel } from "./storefront";
import { adPlatforms } from "./store-themes";
import { type SiteProduct, type StoreSite } from "./store-site";

export async function siteProducts(
  storeId: string,
  published = true,
  base = `/shops/${storeId}`,
  site?: StoreSite,
): Promise<SiteProduct[]> {
  if (site) {
    const { requireFeature } = await import("./platform-features");
    await requireFeature("storefronts");
    if (!site.productIds.length) return [];
  }
  const [products, variants] = await Promise.all([
    listProducts(published, undefined, storeId, site?.id),
    getSupabase()
      .from("product_variants")
      .select("*")
      .eq("store_id", storeId)
      .eq("active", true)
      .order("position"),
  ]);
  if (variants.error) throw new Error("Could not load product options");
  const mediaBase = storefrontMediaBase();
  return products
    .filter((p) => !site || site.productIds.includes(p.id))
    .map((p) => {
      const options = (variants.data ?? [])
        .filter((v) => v.product_id === p.id)
        .map((v) => ({
          id: v.id,
          label: variantLabel(v.options) || "Standard",
          price: v.price_amount,
          ...(!published || p.id === site?.bagOffer?.productId ? { options: v.options ?? {} } : {}),
          ...(soldOut(v) ? { soldOut: true } : {}),
          image: v.image_path?.startsWith(`${storeId}/${p.id}/`)
            ? mediaBase + v.image_path
            : null,
        }));
      let offers: import("./store-page").QuantityOffer[] = [];
      let images: string[] = [];
      let image = p.cover_path
        ? `/api/products/${encodeURIComponent(p.id)}/cover/${p.revision}${p.status === "draft" ? "?preview=1" : ""}`
        : null;
      if (p.kind === "physical") {
        try {
          const hero = parseStorePage(p.page, storeId, p.id).sections.find(
            (s) => s.type === "hero",
          );
          if (hero?.type === "hero") {
            offers = hero.data.offers;
            images = hero.data.media.filter((m) => m.kind === "image").slice(0, 4).map((m) => mediaBase + m.path);
            const media = hero.data.media.find((m) => m.kind === "image");
            image = media
              ? mediaBase + media.path
              : (options[0]?.image ?? null);
          }
        } catch {
          image = options[0]?.image ?? null;
        }
      }
      const ads = p.kind === "physical" ? adPlatforms({
        tiktokPixelId: (p.brand as { tiktokPixelId?: string | null } | null)?.tiktokPixelId ?? null,
        metaPixelId: (p.brand as { metaPixelId?: string | null } | null)?.metaPixelId ?? null,
      }) : [];
      return {
        id: p.id,
        storefrontId: p.storefront_id ?? null,
        slug: p.slug,
        href: `${base}/${p.kind === "physical" ? "s" : "p"}/${encodeURIComponent(p.slug)}`,
        name: p.name,
        description: p.description,
        tagline: p.tagline,
        kind: p.kind,
        image,
        ...(images.length > 1 ? { images } : {}),
        price:
          p.kind === "digital"
            ? p.price_amount
            : options.length
              ? Math.min(...options.map((v) => v.price))
              : null,
        currency: p.currency,
        draft: p.status !== "published",
        offers,
        ...(options.length && options.every((v) => v.soldOut) ? { soldOut: true } : {}),
        ...(p.kind === "physical" && (p.us_shipping === "supplier" || p.us_shipping === "free") ? { quoted: true } : {}),
        ...(ads.length ? { adPlatforms: ads } : {}),
        variants: options,
      };
    });
}

/**
 * Everything shoppers can buy in this workspace right now, across all its shops. `siteProducts` without a
 * storefront leaves out products that belong to one, so use this wherever a workspace picks from its products.
 */
export async function liveProducts(storeId: string): Promise<SiteProduct[]> {
  const published = (await siteProducts(storeId, false)).filter((p) => !p.draft);
  const { publishedSite } = await import("./storefronts");
  const ids = [...new Set(published.flatMap((p) => (p.storefrontId ? [p.storefrontId] : [])))];
  const sites = new Map(await Promise.all(ids.map(async (id) => [id, await publishedSite(storeId, id)] as const)));
  return published.filter((p) => {
    if (!p.storefrontId) return true;
    const site = sites.get(p.storefrontId);
    return !!site?.productIds.includes(p.id) && (site.mode !== "spotlight" || site.heroProductId === p.id);
  });
}
