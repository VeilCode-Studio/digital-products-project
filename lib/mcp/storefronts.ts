import "server-only";
import { getStore, getCatalogProduct, listProducts } from "../catalog";
import { withApps } from "../apps";
import { siteImagePaths } from "../storefronts";
import { loadSiteEditor, saveStoreSite, manageStoreSite } from "../store-sites";
import {
  generateSiteLook,
  siteMediaSrc,
  parseStoreSite,
  type StoreMode,
} from "../store-site";
import { HttpError } from "../http";
import { confirmDelivery, correctedBody, currentDelivery, prepareCorrections, productDelivery, storefrontDelivery } from "../delivery-check";
import { confirmProfit, pageGoalCheck, publishedGoalCheck } from "../profit-check";
import { assistantConfirm, deliveryNotice, siteGoalProfit } from "./profit";
import { uncostedInStorefront, uncostedProduct } from "../uncosted";
import { getEnv } from "../env";
import { getSupabase } from "../supabase";
import { siteReviews } from "../review-marketing";
import { assistantSiteReviews } from "./reviews";
import { saveSiteImage } from "../site-media";
import { publishPhysicalProduct } from "./stores";
import { publishDigitalProduct } from "./digital";
import {
  createStorefront,
  resolveStorefront,
  getStorefrontRecord,
} from "../storefronts";
import { publicSiteUrl } from "../site-domains";
import { createStorefrontPreview } from "../storefront-previews";
import { loadStoreDetails, saveStoreDetails } from "../storefront-details";

export const STOREFRONT_GUIDE = `A workspace can have multiple independent brand storefronts. Select storefront_id from list_storefronts; the document site.id also identifies it. site.productIds is the full catalog membership, not featuredIds. Featured IDs and collection IDs must be subsets. Use create_storefront_product to add an item to this catalog; never create a standalone store for each catalog item. create_storefront_preview_link provides a seven-day external draft URL without admin login. document={revision,site}. Keep revision from get_storefront; changes in another tab return a conflict. site.version=1; mode=spotlight (one hero product) or catalog (many). Set name, description, announcement, logoPath and heroImagePath (owned uploads or null). heroProductId is required for Spotlight. featuredIds and collections[].productIds use IDs from this workspace only. collections=[{id,slug,name,description,productIds}]; pages=[{id,slug,title,body,sections?,plain?}]: body is plain text; give a page sections (the same blocks as the homepage, up to 16, usually starting with one hero) to design it, and they show instead of body. plain=true keeps the blocks but shows body. navigation=[{label,target}] where target is home, shop, collection:<id>, or page:<id>. sections=[{id,type,enabled,title,text,imagePath?,videoPath?,show?,tone?,spacing?,align?,layout?,button?,productId?,items?,label?,italicWords?,italicColor?,link?,productIds?,note? (newsletter small print under the form, or a smaller paragraph in feature)}] with type hero (layout left|right puts a plain rounded photo on that side; omit it on the homepage for the store's own hero style; on a custom page imagePath is the hero's own photo), collections, products (layout simple = photo, name and a View product link without prices; productIds = up to 12 products to show in that order, otherwise the featured ones; button = a centred button under the row), story (layout editorial = arched photo on the right, a thin line beside the heading and button shown as a plain text link; omit layout for the classic look), values (one promise per line of text; or layout columns with items title=a value, text=a short line), banner, quote, newsletter, feature (photo with text; layout left|right), gallery (items with imagePath and optional target; layout grid|mosaic), spotlight (productId), testimonials (items: title=customer name, text=their real words), faq (items: title=question, text=answer) or stats (items: title=fact, text=label). tone=soft|accent|dark, spacing=compact|roomy, align=center, show=desktop|mobile (omit for every screen). videoPath (an uploaded MP4/WebM owned by the workspace, uploaded in the studio) is allowed only on hero, banner and feature; the photo is its poster. label is a small line above the heading; italicWords lists heading words to set in italic, as positions from 0 or as phrases copied from the title (["yourself."]), in the accent colour unless italicColor=text (the heading's colour) or second (look.accent2). button={label,target}, link={label,target} (a second action shown as a text link; hero, feature, story and banner) and item targets use navigation targets, product:<id>, policy:support|refunds|privacy|terms, or section:<id> to scroll to another block on the same page. To show a buyer's published review, set review={id} on a quote block or a testimonials item, with an id from list_reviews and no title or text; PodStore shows the buyer's words, stars, name and a Verified purchase mark. To shorten it add from_sentence and to_sentence (counted from 1, neighbouring sentences only); the cut is marked. Reviews can't be reworded, and typed quotes never carry the mark. Never invent quotes or statistics; reorder the array to rearrange the page. look={background,surface,text,muted,accent (#rrggbb),font (inter|space|fraunces|bricolage|manrope|jakarta|playfair|cormorant|dmserif|syne|outfit),bodyFont (inter|manrope|jakarta|dmsans|outfit|lora),radius (0..40),layout (editorial|gallery|boutique|studio),columns (2|3|4),imageRatio (square|portrait|landscape), headerLayout? (classic|left|centered|minimal), footerLayout? (columns|centered|minimal|statement|row: row = logo, thin line, footerNote and links in one row), pills? (wrap|wrap-phone|scroll: whether the collection buttons on the shop and collection pages wrap everywhere (the default), wrap on phones only, or stay on one swipeable line), stickyHeader? (false lets the header scroll away), accent2? (#rrggbb second accent: value-column headings and italicColor=second words), menuLine? (true underlines the current page in the menu), announcementItalic? (true), buttonArrows? (false leaves the arrow off buttons)}. site.search? (multi-product stores: popup|top|side show matching products as shoppers type, in a centred pop-up or a panel from the top or side; bar puts a search box in the header that opens the pop-up; omit it to open the shop page). site.freeShipping={threshold} (cents, 100..1000000) gives free US shipping once the bag reaches it; it shows only while the workspace has the Free-shipping goal app. site.social=[{network (instagram|tiktok|facebook|youtube|pinterest|x|threads|linkedin),url}] must be the store's real profile addresses on that network; site.footerNote is an optional footer line (200 characters). Text and muted colors need 4.5:1 contrast on background AND surface. Use generate_storefront_look for an accessible starting direction, then customize it. import_storefront_image returns paths for logoPath/heroImagePath. Save drafts with save_storefront_draft; call preview_storefront to show the design inside compatible assistants. Publishing/deletion require the separate manage permission and exact revision/name confirmation. Never invent product facts or reviews. Product publishing requires real files/delivery details and the merchant's ready Stripe account. No tool can charge a customer, buy a domain, refund money or change account credentials.`;

export async function assistantStorefront(
  storeId: string,
  storefrontId?: string,
  includeWorkspaceCatalog = false,
) {
  const data = await loadSiteEditor(storeId, storefrontId, includeWorkspaceCatalog);
  const members = new Set(data.site.productIds);
  const details = data.storefrontId ? await loadStoreDetails(storeId, data.storefrontId) : null;
  return {
    document: { revision: data.revision, site: data.site },
    storefrontId: data.storefrontId,
    products: includeWorkspaceCatalog ? data.products : data.products.filter((product) => members.has(product.id)),
    published: data.published,
    // Seller, returns, processing and delivery, entered once; save_storefront_details changes them.
    storeDetails: details && {
      ...details.details.policies, usShipping: details.details.shipping, accountUsShipping: details.accountRule, delivery: details.delivery, complete: details.complete,
      productsWithTheirOwn: details.products.filter((product) => product.own.length).map(({ id, name, own }) => ({ id, name, own })),
    },
    editorUrl: `${getEnv().APP_URL}/admin/site${data.storefrontId ? "/" + data.storefrontId : ""}`,
    publicUrl: data.storefrontId
      ? await publicSiteUrl(storeId, data.storefrontId)
      : null,
    guide: STOREFRONT_GUIDE + " Set site.checkoutEnabled=false for a public showroom with checkout blocked at the server. Omit it to allow selling.",
  };
}
/** Changes only the details given. Live products never change from here: the merchant does that in the editor. */
export async function assistantSaveDetails(
  storeId: string,
  storefrontId: string,
  change: { policies?: Record<string, unknown>; usShipping?: string | null; delivery?: { amount: number; minDays: number; maxDays: number } },
) {
  const now = await loadStoreDetails(storeId, storefrontId);
  const saved = await saveStoreDetails(storeId, {
    storefrontId, seen: now.seen,
    policies: { ...now.details.policies, ...change.policies },
    shipping: change.usShipping === undefined ? now.details.shipping : change.usShipping,
    ...(change.delivery ? { delivery: change.delivery } : {}),
  }, { liveUnchanged: true });
  return { saved: true, productsUpdated: saved.updated, complete: saved.complete, storeDetails: { ...saved.details.policies, usShipping: saved.details.shipping, delivery: saved.delivery }, ...(await deliveryNotice(() => currentDelivery(storeId, (product) => product.storefront_id === storefrontId))) };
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
  storefrontId?: string,
) {
  const saved = await saveStoreSite(storeId, await ownerId(storeId), {
    action: "save",
    revision,
    site: await assistantSiteReviews(site, storeId),
    storefrontId,
  });
  return { ...saved, ...(await siteGoalProfit(storeId, site)) };
}
export async function assistantCreateSite(
  storeId: string,
  input: {
    name: string;
    mode: StoreMode;
    brief: string;
    description?: string;
    revision: number;
    seed: number;
  },
) {
  const result = await createStorefront(storeId, await ownerId(storeId), input);
  const site = result.site;
  const preview = await createStorefrontPreview(
    storeId,
    await ownerId(storeId),
    result.id,
  );
  return {
    ...result,
    site,
    previewUrl: preview.url,
    previewExpiresAt: preview.expiresAt,
    next: "Add your products, collections and pages with save_storefront_draft. Call preview_storefront to inspect it inside the assistant.",
  };
}
export async function assistantManageSite(
  storeId: string,
  action: "publish" | "unpublish" | "delete",
  revision: number,
  confirm_name: string,
  storefrontId?: string,
  profitAccepted?: boolean,
  deliveryText?: "correct" | "keep",
) {
  const row = await resolveStorefront(storeId, storefrontId, true),
    config = row?.site_draft ?? row?.site_published;
  if (!config) throw new HttpError(404, "Save a storefront draft first.");
  if (config.name !== confirm_name)
    throw new HttpError(400, "Confirm the exact storefront name.");
  const correctText = await prepareCorrections(storeId, action === "publish" ? await assistantConfirm(() => confirmDelivery(deliveryText ?? null, () => storefrontDelivery(storeId, config))) : []);
  if (action === "publish")
    await assistantConfirm(() => confirmProfit(profitAccepted, () => publishedGoalCheck(storeId, row?.id, config), () => uncostedInStorefront(storeId, row?.id, config)));
  return action === "publish"
    ? {
        ...(await saveStoreSite(storeId, await ownerId(storeId), {
          action,
          revision,
          site: config,
          storefrontId: row?.id,
        })),
        ...(await correctText()),
      }
    : manageStoreSite(storeId, await ownerId(storeId), {
        action,
        revision,
        confirm_name,
        storefrontId: row?.id,
      });
}
export async function assistantPublishProduct(
  storeId: string,
  id: string,
  revision: number,
  confirm_name: string,
  profitAccepted?: boolean,
  deliveryText?: "correct" | "keep",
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
  const corrections = await assistantConfirm(() => confirmDelivery(deliveryText ?? null, () => productDelivery(storeId, id)));
  await assistantConfirm(() => confirmProfit(profitAccepted, () => pageGoalCheck(storeId, { id, page: p.page }), () => uncostedProduct(storeId, id)));
  return publishPhysicalProduct(id, storeId, (document) => correctedBody(document, corrections));
}
export async function assistantSiteImage(storeId: string, bytes: Uint8Array) {
  return saveSiteImage(storeId, bytes);
}

/** Draft previews use short-lived image URLs, never owner cookies or storage credentials. */
export async function assistantSitePreview(
  storeId: string,
  version: "draft" | "published" = "draft",
  storefrontId?: string,
) {
  const data = await loadSiteEditor(storeId, storefrontId),
    store = data.storefrontId
      ? await getStorefrontRecord(storeId, data.storefrontId)
      : null;
  const raw =
    version === "published"
      ? store?.site_published
        ? parseStoreSite(store.site_published)
        : null
      : data.site;
  // Previews show the store as shoppers would: settings of apps that aren't installed are left out.
  const site = raw && withApps(raw, data.apps);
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
      .filter(
        (p) =>
          site.productIds.includes(p.id) &&
          (version !== "published" || !p.draft),
      )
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
  for (const path of siteImagePaths(site))
    if (path.startsWith(`${storeId}/site/`))
      imageUrls[siteMediaSrc(path)] = await signed("storefront", path);
  return {
    site,
    products,
    imageUrls,
    /** The buyers' reviews its blocks use, word for word; one that can't be used any more is missing. */
    reviews: await siteReviews(storeId, site, [...site.sections, ...site.pages.flatMap((page) => page.sections ?? [])]),
    revision: data.revision,
    version,
    storeId,
    storefrontId: data.storefrontId,
    editorUrl: `${getEnv().APP_URL}/admin/site/${data.storefrontId}`,
    imageExpiresInSeconds: 600,
    checkoutEnabled: false,
  };
}
export { generateSiteLook };
