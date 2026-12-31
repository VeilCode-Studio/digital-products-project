import { STORE_ID } from "../store-config";
import { productPath } from "../storefront-paths";
import "server-only";
import { HttpError } from "../http";
import { editorDelivery } from "../delivery-check";
import { deliveryNotice, pageGoalProfit } from "./profit";
import { getCatalogProduct } from "../catalog";
import { listSuggestions, suggestChange } from "../change-suggestions";
import { requireGoogleCategory, saveGoogleListing } from "../google-listings";
import { googleListingOf, GoogleListingError, parseGoogleListing } from "../google-product";
import { importStoreMediaBytes, loadStoreEditor, saveStore } from "../manage-stores";
import { THEMES } from "../store-themes";
import { cjPidFromUrl } from "../cj";
import { describeVariant } from "../store-input";
import { ICONS } from "../store-page";

// Physical product stores for assistants (scope "build"). An assistant reads a store as one editable
// document, changes it, and saves it back through the editor's own saveStore, so every rule the editor
// enforces still applies. A draft is saved; a change to a live store waits for the merchant to approve it.

async function draftStore(id: unknown, storeId: string) {
  if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(id)) throw new HttpError(404, "That store doesn't exist.");
  const product = await getCatalogProduct(id, storeId);
  if (!product || product.kind !== "physical") throw new HttpError(404, "That store doesn't exist.");
  return product;
}

/** The store as the document save_store_draft expects back, plus its media and how to use it. */
export async function editableStore(id: string, storeId = STORE_ID) {
  await draftStore(id, storeId);
  const data = await loadStoreEditor(id, storeId);
  return {
    document: {
      id: data.product.id, revision: data.product.revision, name: data.product.name, slug: data.product.slug, tagline: data.product.tagline,
      theme: data.product.theme, brand: data.product.brand, page: data.product.page, variants: data.variants,
      // Only the store's own profile travels in the document, so saving it back never re-saves (or runs
      // into the per-save limit on) every profile in a workspace with many products.
      profiles: data.profiles.filter((profile) => profile.id === data.product.shippingProfileId)
        .map((profile) => ({ id: profile.id, name: profile.name, rates: profile.rates })),
      shippingProfileId: data.product.shippingProfileId, policies: data.product.policies, usShipping: data.product.usShipping ?? null,
    },
    // Entered once for the storefront; the product follows them except the ones it sets itself.
    ...(data.storeDetails ? { storefrontDetails: { policies: data.storeDetails.policies, usShipping: data.storeDetails.shipping, setByThisProduct: data.product.ownDetails ?? [] } } : {}),
    otherProfiles: data.profiles.filter((profile) => profile.id !== data.product.shippingProfileId).map((profile) => ({ id: profile.id, name: profile.name })),
    status: data.product.status,
    editable: true,
    ...(data.product.status === "draft" ? {} : { live: "Shoppers can buy this now. Saving it sends your changes to the merchant to approve; the live product stays as it is until they do." }),
    pageProblem: data.pageProblem,
    media: data.media.map((file) => ({ path: file.path, kind: file.kind, url: data.mediaBase + file.path })),
    editorUrl: `/admin/products/${data.product.id}#product`,
    previewUrl: `${productPath({ store_id: storeId, kind: "physical", slug: data.product.slug })}${data.product.status === "draft" ? "?preview=1" : ""}`,
    guide: STORE_GUIDE,
  };
}

/**
 * Publishes a physical product as it is saved, through the editor's own checks. No shipping profiles are
 * sent: publishing changes none, and a workspace may hold more than one save allows.
 */
export async function publishPhysicalProduct(id: string, storeId = STORE_ID, change: (document: Record<string, unknown>) => Record<string, unknown> = (document) => document) {
  const { document } = await editableStore(id, storeId);
  return saveStore(change({ ...document, profiles: [], status: "published" }), storeId);
}

/** Options with no known cost, so an assistant asks the merchant instead of leaving their profit unknown. */
async function costsToAsk(productId: string, storeId: string) {
  try {
    const { variants } = await loadStoreEditor(productId, storeId);
    const missing = variants.filter((variant) => variant.active && (variant.unit_cost ?? null) === null);
    if (!missing.length) return {};
    return { missingCosts: { options: missing.slice(0, 20).map((variant) => ({ id: variant.id, option: describeVariant(variant.options) })), count: missing.length, next: missing.some((variant) => cjPidFromUrl(variant.supplier_url)) ? "For a CJ product, match each option to CJ's own with suggest_cj_options and PodStore fills the cost in. For anything else, ask the merchant what one costs them and what sending it costs, then save unit_cost and supplier_shipping." : "Ask the merchant what one costs them and what sending it costs, then save unit_cost and supplier_shipping. Never guess." } };
  } catch { return {}; }
}

/** Saves the whole document as a draft; for a live store, keeps it as a suggestion for the merchant to approve. */
export async function saveStoreDraft(document: Record<string, unknown>, storeId = STORE_ID, connectionId: string | null = null, note = "") {
  // Google's details alone don't need the whole page sent back.
  if (document.google !== undefined && Object.keys(document).every((key) => ["id", "revision", "google"].includes(key))) return saveGoogleDetails(document.id, document.google, storeId, connectionId, note);
  const product = await draftStore(document.id, storeId), notice = () => deliveryNotice(() => editorDelivery(storeId, { ...document, id: product.id }, true));
  if (product.status !== "draft") return { ...(await suggestChange(storeId, connectionId, document, note)), ...(await pageGoalProfit(storeId, { ...document, id: product.id })), ...(await notice()) };
  const result = await saveStore({ ...document, status: "draft" }, storeId);
  return { revision: result.revision, slug: result.slug, status: result.status, ...(await costsToAsk(product.id, storeId)), ...(result.costsNotSaved ? { costsNotSaved: "The draft is saved, but its costs couldn't be. Read it again and save the costs once more." } : {}), previewUrl: `${productPath({ ...product, slug: result.slug })}?preview=1`, editorUrl: `/admin/products/${product.id}#product`, ...(await pageGoalProfit(storeId, { ...document, id: product.id })), ...(await notice()) };
}

/** Adds Google details to one product, keeping those already there unless given again. A draft is saved; a live one waits for approval. */
export async function saveGoogleDetails(id: unknown, google: unknown, storeId = STORE_ID, connectionId: string | null = null, note = ""): Promise<{ applied: boolean; waitingForApproval: boolean; suggestionId?: string }> {
  const product = await draftStore(id, storeId);
  let change;
  try { change = parseGoogleListing(google); }
  catch (error) { throw new HttpError(400, error instanceof GoogleListingError ? error.message : "Check the Google details."); }
  if (!change) throw new HttpError(400, "Give at least one Google detail to set.");
  requireGoogleCategory(change);
  const { document } = await editableStore(product.id, storeId);
  const options = new Set(document.variants.flatMap((variant) => Object.keys(variant.options)));
  for (const name of [change.colorOption, change.sizeOption]) if (name && !options.has(name)) throw new HttpError(400, `This product has no option called “${name}”. It has: ${[...options].join(", ") || "none"}.`);
  if (product.status === "draft") { await saveGoogleListing(storeId, product.id, change); return { applied: true, waitingForApproval: false }; }
  // One suggestion waits per product: never push out another change the merchant can still approve.
  const [waiting] = await listSuggestions(storeId, product.id);
  if (waiting && !waiting.outOfDate && !waiting.googleOnly) throw new HttpError(409, "Another change to this product is waiting for approval. The merchant should decide that one first.");
  return suggestChange(storeId, connectionId, { ...document, page: { ...document.page, google: { ...googleListingOf(document.page), ...change } } }, note);
}

export async function addStoreMedia(productId: string, bytes: Uint8Array, storeId = STORE_ID) {
  const product = await draftStore(productId, storeId);
  // A new file only joins the media library: a live page shows it once a change using it is approved.
  const file = await importStoreMediaBytes(product.id, bytes, storeId);
  return { path: file.path, kind: file.kind, url: file.url, use: `Put {"path":"${file.path}","kind":"${file.kind}","alt":"…","poster":null} in a section's media, or the path in a variant's image_path or brand.logoPath, then save the draft.` };
}

export const STORE_GUIDE = `How a store document works (save it back whole with save_store_draft, keeping "revision" as you received it):
- name (≤120), slug (lowercase-hyphenated, ≤80), tagline (≤200), theme: ${THEMES.join(" | ")}.
- brand: { name, logoPath (media path or null), accent ("#rrggbb" or null), supportEmail (needed to publish), tiktokPixelId and metaPixelId (leave as is) }.
- page: { version: 1, sections: [{ id, type, enabled, data }] } in display order. Section types and data:
  announcement { text } · hero { headline, subheadline, media: Media[], highlights: string[], badges: string[], offers: [{ quantity (2-10), percentOff (1-50), label }] (up to 3 bundle tiers, each larger with a bigger discount) }
  showcase { eyebrow, headline, text, media, layout: "split"|"centered", tone, watermark, buttonLabel }
  benefits { title, layout: "grid"|"spotlight", media, items: [{ icon, title, text }] }
  features { items: [{ eyebrow, title, text, media }] } · image_banner { media, headline, text, buttonLabel }
  bento { eyebrow, title, layout: "bento"|"masonry", tiles: [{ size: "small"|"wide"|"tall"|"large", media, icon|null, title, text, tone }] }
  statement { quote, attribution, tone } · video_strip { title, videos: [{ media, caption }] }
  how_it_works { title, steps: [{ title, text }] } · comparison { title, ourLabel, theirLabel, rows: [{ feature, ours, theirs }] }
  size_guide { title, note, columns: string[], rows: string[][] } · specs { title, rows: [{ label, value }] }
  reviews { title, items: [{ name, location, rating (1-5), title, text, media (image or null) }] } (only genuine customer reviews, word for word: never write, invent or edit reviews) · guarantee { title, text } · faq { title, items: [{ question, answer }] } · final_cta { headline, text }
  related { title, source: "auto"|"picked", productIds: string[] (up to 8 product ids from the same storefront, or from the workspace's other standalone stores, used when source is "picked"), count (2-8, for "auto"), layout: "grid"|"row" } (once per page; "auto" shows products from the same storefront collection first; only published products ever show to shoppers)
  Media = { path, kind: "image"|"video", alt, poster: null } using paths from this store's media (add files with import_file). tone: "plain"|"soft"|"accent".
  icon: ${ICONS.join(", ")}.
- variants: [{ id (uuid), options: { "Color": "Black" }, sku, price_amount (cents), compare_at_amount (cents or null), image_path, active, supplier_url, supplier_sku, unit_cost, supplier_shipping }]. New variants need a new uuid.
  unit_cost is what one costs the merchant and supplier_shipping what sending one to the US costs them, both in cents and private; null means not known. They decide the profit shown everywhere, so ask the merchant for them when they're null and never guess. CJ's and Printful's own prices are filled in by PodStore: leave those alone. Keep unit_cost_seen and supplier_shipping_seen as you received them.
- profiles: shipping profiles to save with the store: [{ id (uuid), name, rates: [{ id (uuid), market: "US"|"GB", name, amount (cents), currency: "usd"|"gbp", min_days, max_days, active }] }]. shippingProfileId picks the store's profile: the document holds that one, and otherProfiles lists the workspace's others by id, which shippingProfileId may also name.
- page.google (what Google and Pinterest are told; shoppers never see it): { category (Google category id), gender: "female"|"male"|"unisex", ageGroup: "newborn"|"infant"|"toddler"|"kids"|"adult", colorOption and sizeOption (which option holds each, when not the one named Color or Size), color and size (only when no option holds it), sizes: { "M Recommended 85kg": "M" } }. To change only these, send save_store_draft { id, google: {…} }, or use suggest_google_details for several products. Never guess who a product is for.
- policies: { version: 1, sellerName, sellerAddress, processingDays: { min, max }, returnWindowDays, returnShippingPaidBy: "customer"|"store", refundDays, lostParcelDays, responseTime, governingLaw, extra: {}, updatedAt } (or {} until known). In a storefront these come from its store details (storefrontDetails in the response): leave them alone unless this one product really differs, and use save_storefront_details to change them for every product. A value you change here becomes this product's own; send ownDetails (the full list of names it sets itself, [] for none) to make it follow the storefront again.
- usShipping: who pays US delivery: "supplier" (buyers pay the supplier's live price), "free" (the store pays), "rates" (the shipping profile's own rates), or null to follow the account's setting. Never write "free shipping" or a returns period on a page unless these settings make it true.
All text is plain text. Unknown fields are dropped. The owner reviews and publishes in the admin.`;
