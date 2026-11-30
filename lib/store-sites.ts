import "server-only";
import { getStore, listProducts } from "./catalog";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { paymentContext } from "./payment-connections";
import { parseStorePage } from "./store-page";
import { storefrontMediaBase, variantLabel } from "./storefront";
import {
  parseStoreSite,
  starterSite,
  SiteError,
  type SiteProduct,
  type StoreSite,
} from "./store-site";

export async function siteProducts(
  storeId: string,
  published = true,
  base = `/shops/${storeId}`,
): Promise<SiteProduct[]> {
  const [products, variants] = await Promise.all([
    listProducts(published, undefined, storeId),
    getSupabase()
      .from("product_variants")
      .select("*")
      .eq("store_id", storeId)
      .eq("active", true)
      .order("position"),
  ]);
  if (variants.error) throw new Error("Could not load product options");
  const mediaBase = storefrontMediaBase();
  return products.map((p) => {
    const options = (variants.data ?? [])
      .filter((v) => v.product_id === p.id)
      .map((v) => ({
        id: v.id,
        label: variantLabel(v.options) || "Standard",
        price: v.price_amount,
        image: v.image_path?.startsWith(`${storeId}/${p.id}/`)
          ? mediaBase + v.image_path
          : null,
      }));
    let offers: import("./store-page").QuantityOffer[] = [];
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
          const media = hero.data.media.find((m) => m.kind === "image");
          image = media ? mediaBase + media.path : (options[0]?.image ?? null);
        }
      } catch {
        image = options[0]?.image ?? null;
      }
    }
    return {
      id: p.id,
      slug: p.slug,
      href: `${base}/${p.kind === "physical" ? "s" : "p"}/${encodeURIComponent(p.slug)}`,
      name: p.name,
      tagline: p.tagline,
      kind: p.kind,
      image,
      price:
        p.kind === "digital"
          ? p.price_amount
          : options.length
            ? Math.min(...options.map((v) => v.price))
            : null,
      currency: p.currency,
      draft: p.status !== "published",
      offers,
      variants: options,
    };
  });
}
export async function loadSiteEditor(storeId: string) {
  const [store, products] = await Promise.all([
    getStore(storeId),
    siteProducts(storeId, false),
  ]);
  const draft = store.site_draft
    ? parseStoreSite(store.site_draft)
    : starterSite(
        store.name,
        store.site_mode ?? "catalog",
        store.bio || store.tagline,
        [...storeId].reduce(
          (n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0,
          0,
        ),
      );
  return {
    site: draft,
    products,
    revision: store.site_revision ?? 0,
    published: !!store.site_published,
    publishedAt: store.site_published_at ?? null,
  };
}
export async function publishedSite(
  storeId: string,
): Promise<StoreSite | null> {
  const { data: store, error } = await getSupabase()
    .from("stores")
    .select("site_published")
    .eq("id", storeId)
    .maybeSingle();
  if (error) throw new Error("Could not load storefront");
  if (!store?.site_published) return null;
  try {
    return parseStoreSite(store.site_published);
  } catch {
    return null;
  }
}
export async function saveStoreSite(
  storeId: string,
  ownerId: string,
  body: Record<string, unknown>,
) {
  let site: StoreSite;
  try {
    site = parseStoreSite(body.site);
  } catch (error) {
    if (error instanceof SiteError) throw new HttpError(400, error.message);
    throw error;
  }
  if (!Number.isSafeInteger(body.revision) || Number(body.revision) < 0)
    throw new HttpError(400, "Reload the editor to get the latest version.");
  if (
    [site.logoPath, site.heroImagePath].some(
      (path) => path && !path.startsWith(`${storeId}/site/`),
    )
  )
    throw new HttpError(400, "Choose images uploaded to this store only.");
  const products = await listProducts(false, undefined, storeId);
  const requested = [
    ...site.featuredIds,
    ...site.collections.flatMap((c) => c.productIds),
    ...(site.heroProductId ? [site.heroProductId] : []),
  ];
  if (requested.some((id) => !products.some((p) => p.id === id)))
    throw new HttpError(400, "Choose products from this workspace only.");
  const publish = body.action === "publish";
  if (publish) {
    const selected =
      site.mode === "spotlight"
        ? products.filter((p) => p.id === site.heroProductId)
        : products;
    if (!selected.some((p) => p.status === "published"))
      throw new HttpError(
        409,
        "Publish at least one product before opening your store.",
      );
    if (
      site.heroProductId &&
      !products.some(
        (p) => p.id === site.heroProductId && p.status === "published",
      )
    )
      throw new HttpError(
        409,
        "Publish your hero product before publishing your storefront.",
      );
    if (
      site.featuredIds.length &&
      site.mode === "catalog" &&
      !products.some(
        (p) => site.featuredIds.includes(p.id) && p.status === "published",
      )
    )
      throw new HttpError(
        409,
        "Feature at least one published product on your homepage.",
      );
    if (site.mode === "spotlight" && !site.heroProductId)
      throw new HttpError(
        409,
        "Choose the product your Spotlight store will feature.",
      );
    if (!site.sections.some((s) => s.enabled && s.type === "products"))
      throw new HttpError(
        409,
        "Keep a products section visible so customers can shop.",
      );
    await paymentContext(storeId);
  }
  const { data, error } = await getSupabase()
    .from("stores")
    .update({
      site_mode: site.mode,
      site_draft: site,
      site_revision: Number(body.revision) + 1,
      ...(publish
        ? { site_published: site, site_published_at: new Date().toISOString() }
        : {}),
    })
    .eq("id", storeId)
    .eq("owner_user_id", ownerId)
    .eq("site_revision", Number(body.revision))
    .select("site_revision,site_published_at")
    .maybeSingle();
  if (error)
    throw new HttpError(
      503,
      "Your store could not be saved. Please try again.",
    );
  if (!data)
    throw new HttpError(
      409,
      "This store changed in another tab. Reload before saving.",
    );
  return { revision: data.site_revision, publishedAt: data.site_published_at };
}

/** Live lifecycle actions share the same owner/revision checks for admin and granted assistants. */
export async function manageStoreSite(storeId: string, ownerId: string, body: Record<string, unknown>) {
  if (!['delete','unpublish'].includes(String(body.action)) || !Number.isSafeInteger(body.revision)) throw new HttpError(400,"Reload your storefront before continuing.");
  const store=await getStore(storeId);
  const config=store.site_draft??store.site_published;
  if(!config)throw new HttpError(404,"There is no saved storefront to remove.");
  if(body.confirm_name!==config.name)throw new HttpError(400,"Type the storefront name to confirm.");
  const {data,error}=await getSupabase().from('stores').update({site_published:null,site_published_at:null,site_revision:Number(body.revision)+1,...(body.action==='delete'?{site_draft:null}:{})}).eq('id',storeId).eq('owner_user_id',ownerId).eq('site_revision',Number(body.revision)).select('site_revision').maybeSingle();
  if(error)throw new HttpError(503,"The storefront could not be updated.");
  if(!data)throw new HttpError(409,"This storefront changed. Reload before continuing.");
  return {revision:data.site_revision,deleted:body.action==='delete',published:false};
}
