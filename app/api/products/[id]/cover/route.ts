import { getCatalogProduct, getPublishedProductById } from "@/lib/catalog";
import { getSupabase } from "@/lib/supabase";
import { getEnv } from "@/lib/env";
import { ownerUser } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { STORE_ID } from "@/lib/store-config";
import { requireCatalogFeature } from "@/lib/platform-features";
import { digitalGallery } from "@/lib/digital-gallery";

export const runtime = "nodejs";
export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string; version?: string; showcaseIndex?: string }> },
) {
  try {
    const params = new URL(req.url).searchParams;
    const preview = params.get("preview") === "1";
    const { id, version, showcaseIndex } = await ctx.params;
    const owner = preview ? await ownerUser() : null;
    if (preview && !owner)
      return new Response(null, {
        status: 404,
        headers: { "Cache-Control": "private, no-store" },
      });
    const workspace = owner ? await workspaceForUser(owner.id) : null;
    const product = workspace
      ? await getCatalogProduct(id, workspace.storeId)
      : await getPublishedProductById(id);
    await requireCatalogFeature(product?.storefront_id);
    const missing = () =>
      new Response(null, {
        status: 404,
        headers: { "Cache-Control": "private, no-store" },
      });
    if (!product) return missing();
    const image = showcaseIndex === undefined
      ? { path: product.cover_path, contentType: product.cover_type }
      : product.kind === "digital" && /^\d$/.test(showcaseIndex) && version === String(product.revision)
        ? digitalGallery(product.showcase_images, product.store_id, product.id)[Number(showcaseIndex)]
        : null;
    if (!image?.path || !image.contentType || !["image/png", "image/jpeg", "image/webp"].includes(image.contentType)) return missing();
    if (
      product.store_id !== STORE_ID &&
      !image.path.startsWith(
        `${product.store_id}/${product.id}/covers/`,
      )
    )
      return missing();
    const { data, error } = await getSupabase()
      .storage.from(getEnv().SUPABASE_BUCKET)
      .download(image.path);
    if (error || !data) return new Response(null, { status: 404 });
    return new Response(data, {
      headers: {
        "Content-Type": image.contentType,
        "X-Content-Type-Options": "nosniff",
        // /cover/<revision> changes whenever the product does, so that address can be kept. A day, not a
        // year, so a withdrawn product's cover doesn't linger.
        "Cache-Control": preview
          ? "private, no-store"
          : version === String(product.revision)
            ? "public, max-age=86400, stale-while-revalidate=604800"
            : "public, max-age=60",
        ...(preview ? { Vary: "Cookie" } : {}),
      },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
