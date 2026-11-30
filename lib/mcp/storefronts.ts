import "server-only";
import { getStore, getCatalogProduct, listProducts } from "../catalog";
import { loadSiteEditor, saveStoreSite, manageStoreSite } from "../store-sites";
import {
  generateSiteLook,
  starterSite,
  siteMediaSrc,
  parseStoreSite,
  type StoreMode,
} from "../store-site";
import { HttpError } from "../http";
import { getEnv } from "../env";
import { getSupabase } from "../supabase";
import { saveSiteImage } from "../site-media";
import { editableStore } from "./stores";
import { saveStore } from "../manage-stores";
import { publishDigitalProduct } from "./digital";

export const STOREFRONT_GUIDE = `A workspace has one brand storefront, separate from its individual product pages. document={revision,site}. Keep revision from get_storefront; changes in another tab return a conflict. site.version=1; mode=spotlight (one hero product) or catalog (many). Set name, description, announcement, logoPath and heroImagePath (owned uploads or null). heroProductId is required for Spotlight. featuredIds and collections[].productIds use IDs from this workspace only. collections=[{id,slug,name,description,productIds}]; pages=[{id,slug,title,body}] (plain text). navigation=[{label,target}] where target is home, shop, collection:<id>, or page:<id>. sections=[{id,type,enabled,title,text}] with hero, collections, products or story; reorder the array to rearrange the homepage. look={background,surface,text,muted,accent (#rrggbb),font (inter|space|fraunces|bricolage|manrope|jakarta),bodyFont (inter|manrope|jakarta),radius (0..40),layout (editorial|gallery|boutique|studio),columns (2|3|4),imageRatio (square|portrait|landscape)}. Text and muted colors need 4.5:1 contrast on background AND surface. Use generate_storefront_look for an accessible starting direction, then customize it. import_storefront_image returns paths for logoPath/heroImagePath. Save drafts with save_storefront_draft; call preview_storefront to show the design inside compatible assistants. Publishing/deletion require the separate manage permission and exact revision/name confirmation. Never invent product facts or reviews. Product publishing requires real files/delivery details and the merchant's ready Stripe account. No tool can charge a customer, buy a domain, refund money or change account credentials.`;

export async function assistantStorefront(storeId: string) {
  const data = await loadSiteEditor(storeId);
  return {
    document: { revision: data.revision, site: data.site },
    products: data.products,
    published: data.published,
    editorUrl: `${getEnv().APP_URL}/admin/site`,
    guide: STOREFRONT_GUIDE,
  };
}
async function ownerId(storeId: string) {
  const store = await getStore(storeId);
  if (!store.owner_user_id)
    throw new HttpError(409, "This workspace has no verified owner.");
  return store.owner_user_id;
}
export async function assistantSaveSite(
  storeId: string,
  revision: number,
  site: Record<string, unknown>,
) {
  return saveStoreSite(storeId, await ownerId(storeId), {
    action: "save",
    revision,
    site,
  });
}
export async function assistantCreateSite(
  storeId: string,
  input: {
    name: string;
    mode: StoreMode;
    brief: string;
    revision: number;
    seed: number;
  },
) {
  const site = starterSite(input.name, input.mode, input.brief, input.seed);
  const result = await assistantSaveSite(
    storeId,
    input.revision,
    site as unknown as Record<string, unknown>,
  );
  return {
    ...result,
    site,
    next: "Add your products, collections and pages with save_storefront_draft. Call preview_storefront to inspect it inside the assistant.",
  };
}
export async function assistantManageSite(
  storeId: string,
  action: "publish" | "unpublish" | "delete",
  revision: number,
  confirm_name: string,
) {
  const store = await getStore(storeId),
    config = store.site_draft ?? store.site_published;
  if (!config) throw new HttpError(404, "Save a storefront draft first.");
  if (config.name !== confirm_name)
    throw new HttpError(400, "Confirm the exact storefront name.");
  return action === "publish"
    ? saveStoreSite(storeId, await ownerId(storeId), {
        action,
        revision,
        site: config,
      })
    : manageStoreSite(storeId, await ownerId(storeId), {
        action,
        revision,
        confirm_name,
      });
}
export async function assistantPublishProduct(
  storeId: string,
  id: string,
  revision: number,
  confirm_name: string,
) {
  const p = await getCatalogProduct(id, storeId);
  if (!p) throw new HttpError(404, "This product was not found.");
  if (p.revision !== revision)
    throw new HttpError(
      409,
      "This product changed. Read it again before publishing.",
    );
  if (p.name !== confirm_name)
    throw new HttpError(400, "Confirm the exact product name.");
  if (p.kind === "digital") return publishDigitalProduct(p, storeId);
  const { document } = await editableStore(id, storeId);
  return saveStore({ ...document, status: "published" }, storeId);
}
export async function assistantSiteImage(storeId: string, bytes: Uint8Array) {
  return saveSiteImage(storeId, bytes);
}

/** Draft previews use short-lived image URLs, never owner cookies or storage credentials. */
export async function assistantSitePreview(
  storeId: string,
  version: "draft" | "published" = "draft",
) {
  const data = await loadSiteEditor(storeId),
    store = await getStore(storeId);
  const site =
    version === "published"
      ? store.site_published
        ? parseStoreSite(store.site_published)
        : null
      : data.site;
  if (!site) throw new HttpError(404, "This storefront is not published yet.");
  const rows = await listProducts(false, undefined, storeId),
    db = getSupabase(),
    imageUrls: Record<string, string> = {};
  async function signed(bucket: string, path: string) {
    const r = await db.storage.from(bucket).createSignedUrl(path, 600);
    if (r.error || !r.data?.signedUrl)
      throw new HttpError(503, "A preview image is unavailable.");
    return r.data.signedUrl;
  }
  const products = await Promise.all(
    data.products
      .filter((p) => version !== "published" || !p.draft)
      .map(async (p) => {
        const row = rows.find((r) => r.id === p.id);
        return {
          ...p,
          image:
            p.kind === "digital" && row?.cover_path
              ? await signed(getEnv().SUPABASE_BUCKET, row.cover_path)
              : p.image,
        };
      }),
  );
  for (const path of [site.logoPath, site.heroImagePath])
    if (path && path.startsWith(`${storeId}/site/`))
      imageUrls[siteMediaSrc(path)] = await signed("storefront", path);
  return {
    site,
    products,
    imageUrls,
    revision: data.revision,
    version,
    storeId,
    editorUrl: `${getEnv().APP_URL}/admin/site`,
    imageExpiresInSeconds: 600,
    checkoutEnabled: false,
  };
}
export { generateSiteLook };
