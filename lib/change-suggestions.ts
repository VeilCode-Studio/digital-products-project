import "server-only";
import { randomUUID } from "node:crypto";
import { getSupabase } from "./supabase";
import { getCatalogProduct } from "./catalog";
import { cjQuotes, cjDetailsFromLink, recordSupplierCosts } from "./supplier-costs";
import { deliveryTerms } from "./delivery-terms";
import { confirmDelivery, correctedBody, editorDelivery, type DeliveryAnswer } from "./delivery-check";
import { confirmProfit, pageGoalCheck } from "./profit-check";
import { HttpError } from "./http";
import { importCjPhotos } from "./cj-media";
import { loadStoreEditor, saveStore } from "./manage-stores";
import { combinationKey, describeVariant, MAX_VARIANTS, type VariantInput } from "./store-input";
import { marginBothWays } from "./unit-margin";
import { formatMoney } from "./store-config";
import { AGE_LABELS, GENDER_LABELS, googleListingOf, type GoogleListing } from "./google-product";
import { googleCategoryPath } from "./google-taxonomy";
import type { ProductChangeSuggestion } from "./database.types";
import type { SuggestionDecision, SuggestionLine, SuggestionReview } from "./change-suggestions-shared";
import { applyCjOptions, defaultCjOptions } from "@/components/store-editor/cj-draft";
import { saveRequest, toDraft } from "@/components/store-editor/draft";

// Assistants may suggest changes to a live product; nothing reaches shoppers until one is approved. The merchant
// does that in the admin, or lets an assistant do it by giving it the separate "manage" permission.

type Costs = Record<string, { cost: number; shipping: number | null }>;
const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;

/** Google details in the words the merchant uses. */
const googleWords = (listing: GoogleListing) => [
  listing.category ? googleCategoryPath(listing.category)?.split(" > ").at(-1) ?? `Category ${listing.category}` : "",
  listing.gender ? GENDER_LABELS[listing.gender] : "", listing.ageGroup ? AGE_LABELS[listing.ageGroup].split(" (")[0] : "",
  listing.colorOption ? `Colour from “${listing.colorOption}”` : "", listing.color ? `Colour: ${listing.color}` : "",
  listing.sizeOption ? `Size from “${listing.sizeOption}”` : "", listing.size ? `Size: ${listing.size}` : "",
  listing.sizes ? `Sizes sent as ${Object.values(listing.sizes).join(", ")}` : "",
].filter(Boolean);

/** The same text for the same content, whatever order the database returned its keys in. */
const stable = (value: unknown): string => JSON.stringify(value, (_key, entry) =>
  entry && typeof entry === "object" && !Array.isArray(entry) ? Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== undefined && v !== null).sort(([a], [b]) => a.localeCompare(b))) : entry);

/** Keeps an assistant's changes for the merchant to approve. Checked exactly like a save, but nothing is saved. */
export async function suggestChange(storeId: string, connectionId: string | null, raw: Record<string, unknown>, note = "", costs: Costs = {}) {
  const data = await loadStoreEditor(String(raw.id ?? ""), storeId);
  if (data.product.status !== "published") throw new HttpError(409, "This product isn't live. Save it with save_store_draft instead.");
  const now = new Map(data.variants.map((variant) => [variant.id, variant]));
  const variants = (Array.isArray(raw.variants) ? raw.variants : []).map((entry) => {
    const variant = record(entry), current = now.get(String(variant.id));
    // Orders keep lowering stock while this waits, so stock the assistant didn't change is never written back.
    // Costs work the same way: suppliers' prices are filled in meanwhile.
    return current ? { ...variant, stock: variant.stock === undefined ? current.stock : variant.stock, stock_seen: current.stock, unit_cost_seen: current.unit_cost ?? null, supplier_shipping_seen: current.supplier_shipping ?? null } : variant;
  });
  // Shipping profiles are shared between products, so a suggestion about one product never edits them.
  const document = { ...raw, action: undefined, variants, profiles: [], status: "published" };
  const checked = await saveStore(document, storeId, { checkOnly: true });
  const db = getSupabase();
  const { error: replaceError } = await db.from("product_change_suggestions").update({ status: "replaced", decided_at: new Date().toISOString() })
    .eq("store_id", storeId).eq("product_id", data.product.id).eq("status", "pending");
  if (replaceError) throw new Error("Could not replace the earlier suggestion");
  const id = randomUUID();
  const { error } = await db.from("product_change_suggestions").insert({
    id, store_id: storeId, product_id: data.product.id, connection_id: connectionId, revision: checked.revision,
    document: JSON.parse(JSON.stringify(document)), costs, note: note.replace(/\s+/g, " ").trim().slice(0, 500), status: "pending",
  });
  if (error) throw error.code === "23505" ? new HttpError(409, "Another suggestion for this product was just made. Read it with get_store and try again.") : new Error("Could not keep the suggestion");
  const [review] = await listSuggestions(storeId, data.product.id);
  return {
    suggestionId: id, applied: false, waitingForApproval: true,
    changes: review ? { added: review.lines.filter((line) => line.isNew).length, kept: review.lines.filter((line) => !line.isNew).length, removed: review.removed, other: review.other } : null,
    reviewUrl: `/admin/products/${data.product.id}#product`,
    next: "The live product has NOT changed. Tell the merchant it's waiting under Connections, Assistants, where they can approve or decline it.",
  };
}

function reviewOf(row: ProductChangeSuggestion, data: Awaited<ReturnType<typeof loadStoreEditor>>, terms: Awaited<ReturnType<typeof deliveryTerms>>, assistant: string | null): SuggestionReview {
  const document = record(row.document), costs = record(row.costs) as Costs;
  const next = (Array.isArray(document.variants) ? document.variants : []) as VariantInput[], before = new Map(data.variants.map((variant) => [variant.id, variant]));
  const lines = next.map((variant): SuggestionLine => {
    const was = before.get(variant.id), known = costs[variant.id];
    // Without the supplier's shipping price, what's kept is unknown rather than guessed.
    const kept = known && known.shipping !== null ? marginBothWays(variant.price_amount, known.cost, known.shipping, terms(row.product_id, variant.price_amount)).now : null;
    const changes = was ? [
      combinationKey(was.options) !== combinationKey(variant.options) ? `was ${describeVariant(was.options) || "one option"}` : "",
      (was.compare_at_amount ?? null) !== (variant.compare_at_amount ?? null) ? "compare-at price" : "",
      (was.image_path ?? null) !== (variant.image_path ?? null) ? "photo" : "",
      (was.supplier_sku || null) !== (variant.supplier_sku || null) || (was.supplier_url || null) !== (variant.supplier_url || null) ? "supplier match" : "",
      (was.sku || null) !== (variant.sku || null) ? "SKU" : "",
      was.active !== variant.active ? (variant.active ? "back on sale" : "taken off sale") : "",
      (variant.stock ?? null) !== (variant.stock_seen ?? null) ? `stock set to ${variant.stock ?? "not counted"}` : "",
      typeof variant.unit_cost === "number" && variant.unit_cost !== (variant.unit_cost_seen ?? null) ? `your cost set to ${formatMoney(variant.unit_cost, "usd")}` : "",
      typeof variant.supplier_shipping === "number" && variant.supplier_shipping !== (variant.supplier_shipping_seen ?? null) ? `supplier shipping set to ${formatMoney(variant.supplier_shipping, "usd")}` : "",
    ].filter(Boolean) : [];
    return { id: variant.id, label: describeVariant(variant.options) || "Your product", isNew: !was, price: variant.price_amount, was: was && was.price_amount !== variant.price_amount ? was.price_amount : null, cost: known?.cost ?? null, keep: kept?.profit ?? null, margin: kept?.margin ?? null, changes };
  });
  const ids = new Set(next.map((variant) => variant.id)), { product } = data;
  const { google: googleWas, ...pageWas } = record(product.page), { google: googleNow, ...pageNow } = record(document.page);
  const google = stable(googleWas ?? null) === stable(googleNow ?? null) ? [] : googleWords(googleListingOf({ google: googleNow }));
  const other = ([["Name", product.name, document.name], ["Web address", product.slug, document.slug], ["Tagline", product.tagline, document.tagline], ["Theme", product.theme, document.theme],
    ["Page content", pageWas, pageNow], ["Google details", googleWas, googleNow], ["Brand and contact details", product.brand, document.brand], ["Store policies", product.policies, document.policies], ["Shipping profile", product.shippingProfileId, document.shippingProfileId],
    ["Who pays US delivery", product.usShipping ?? null, document.usShipping === undefined ? product.usShipping ?? null : document.usShipping]] as const)
    .filter(([, was, now]) => stable(was ?? null) !== stable(now ?? null)).map(([label]) => label);
  const removed = data.variants.filter((variant) => !ids.has(variant.id)).map((variant) => describeVariant(variant.options) || "The single option");
  return {
    id: row.id, productId: row.product_id, productName: product.name, assistant, note: row.note, createdAt: row.created_at,
    outOfDate: product.revision !== row.revision, lines, removed, other, google,
    googleOnly: other.length === 1 && other[0] === "Google details" && !removed.length && !lines.some((line) => line.isNew || line.was !== null || line.changes.length),
    document,
  };
}

/** Suggestions waiting for the merchant, newest first; for one product when given. */
export async function listSuggestions(storeId: string, productId?: string): Promise<SuggestionReview[]> {
  const db = getSupabase();
  let query = db.from("product_change_suggestions").select("*").eq("store_id", storeId).eq("status", "pending");
  if (productId) query = query.eq("product_id", productId);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error("Could not load suggestions");
  const rows = (data ?? []) as ProductChangeSuggestion[];
  if (!rows.length) return [];
  const { data: connections } = await db.from("mcp_connections").select("id, name").eq("store_id", storeId);
  const names = new Map(((connections ?? []) as { id: string; name: string }[]).map((entry) => [entry.id, entry.name]));
  const products = (await Promise.all(rows.map((row) => getCatalogProduct(row.product_id, storeId)))).filter((product) => product !== null);
  const terms = await deliveryTerms(storeId, products);
  return (await Promise.all(rows.map(async (row) => {
    try { return reviewOf(row, await loadStoreEditor(row.product_id, storeId), terms, names.get(row.connection_id ?? "") ?? null); }
    catch (failure) { console.error("Suggestion unreadable", failure instanceof Error ? failure.message.slice(0, 160) : ""); return null; }
  }))).filter((review) => review !== null);
}

export async function countSuggestions(storeId: string) {
  const { count, error } = await getSupabase().from("product_change_suggestions").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("status", "pending");
  return error ? 0 : count ?? 0;
}

/**
 * The merchant's decision. `approve` saves the change to the live product; `used` only closes a suggestion
 * they saved from the editor themselves. The save checks the revision, so approving twice changes nothing twice.
 */
export async function decideSuggestion(storeId: string, id: unknown, decision: unknown, by: string | null = null, acknowledged?: unknown, deliveryText: DeliveryAnswer = null) {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "This suggestion no longer exists.");
  if (decision !== "approve" && decision !== "decline" && decision !== "used") throw new HttpError(400, "Choose approve or decline.");
  const db = getSupabase();
  const { data, error } = await db.from("product_change_suggestions").select("*").eq("id", id).eq("store_id", storeId).maybeSingle();
  if (error) throw new Error("Could not load the suggestion");
  const row = data as ProductChangeSuggestion | null;
  if (!row || row.status !== "pending") throw new HttpError(409, "This suggestion was already dealt with. Reload the page.");
  let revision: number | null = null;
  if (decision === "approve") {
    const product = await getCatalogProduct(row.product_id, storeId);
    if (!product) throw new HttpError(404, "This product no longer exists.");
    if (product.status !== "published") throw new HttpError(409, "This product isn't live any more. Review the change in the editor instead.");
    if (product.revision !== row.revision) throw new HttpError(409, "The product was changed after this was suggested. Decline it and ask your assistant for a new one.");
    // Only what the suggestion itself brings about: text that was there already isn't this decision's.
    const document = { ...record(row.document), id: row.product_id, profiles: [], status: "published" };
    const change = correctedBody(document, await confirmDelivery(deliveryText, () => editorDelivery(storeId, document, false)));
    await confirmProfit(acknowledged, () => pageGoalCheck(storeId, change));
    revision = (await saveStore({ ...change, revision: row.revision }, storeId)).revision;
  }
  const { error: saveError } = await db.from("product_change_suggestions").update({ status: decision === "decline" ? "declined" : "approved", decided_at: new Date().toISOString(), decided_by: by?.trim().slice(0, 120) || null }).eq("id", row.id).eq("store_id", storeId).eq("status", "pending");
  if (saveError) console.error("Suggestion decided but not closed");
  return { productId: row.product_id, revision };
}

/** What was approved or declined lately, and by whom. */
export async function recentDecisions(storeId: string, limit = 10): Promise<SuggestionDecision[]> {
  const db = getSupabase();
  const { data, error } = await db.from("product_change_suggestions").select("id, product_id, status, decided_at, decided_by").eq("store_id", storeId)
    .in("status", ["approved", "declined"]).order("decided_at", { ascending: false }).limit(limit);
  if (error) throw new Error("Could not load decisions");
  const rows = (data ?? []) as Pick<ProductChangeSuggestion, "id" | "product_id" | "status" | "decided_at" | "decided_by">[];
  if (!rows.length) return [];
  const { data: products } = await db.from("products").select("id, name").eq("store_id", storeId).in("id", [...new Set(rows.map((row) => row.product_id))]);
  const names = new Map(((products ?? []) as { id: string; name: string }[]).map((product) => [product.id, product.name]));
  return rows.map((row) => ({ id: row.id, productId: row.product_id, productName: names.get(row.product_id) ?? "A product", approved: row.status === "approved", by: row.decided_by ?? null, at: row.decided_at ?? "" }));
}

/** The waiting suggestions as an assistant with the manage permission reads them. Amounts in cents. */
export async function waitingForAssistant(storeId: string, productId?: string) {
  const reviews = await listSuggestions(storeId, productId);
  return {
    suggestions: reviews.map((review) => ({
      suggestion_id: review.id, product_id: review.productId, product_name: review.productName, suggested_by: review.assistant, note: review.note, suggested_at: review.createdAt,
      can_approve: !review.outOfDate, ...(review.outOfDate ? { out_of_date: "The product was changed after this was suggested. Decline it and suggest it again." } : {}),
      options: review.lines.map((line) => ({ option: line.label, is_new: line.isNew, price: line.price, price_before: line.was, supplier_cost: line.cost, merchant_keeps: line.keep, changes: line.changes })),
      options_removed: review.removed, also_changes: review.other, ...(review.google.length ? { google_details: review.google } : {}),
    })),
    next: reviews.length ? "Show the merchant what changes, above all what is removed or repriced, and decide one only when they ask for that product." : "Nothing is waiting for approval.",
  };
}

/** One suggestion decided by an assistant the merchant gave the manage permission. Same checks as the button. */
export async function assistantDecideSuggestion(storeId: string, assistant: string, input: { suggestion_id: string; confirm_name: string; decision: "approve" | "decline"; profit_warning_accepted?: boolean; delivery_text?: "correct" | "keep" }) {
  if (input.decision !== "approve" && input.decision !== "decline") throw new HttpError(400, "Choose approve or decline.");
  const review = (await listSuggestions(storeId)).find((entry) => entry.id === input.suggestion_id);
  if (!review) throw new HttpError(409, "This suggestion isn't waiting any more. Read list_product_suggestions again.");
  if (review.productName !== input.confirm_name) throw new HttpError(400, "Confirm the exact product name from list_product_suggestions.");
  const { revision } = await decideSuggestion(storeId, review.id, input.decision, assistant, input.profit_warning_accepted, input.delivery_text ?? null);
  if (input.decision === "approve") {
    // Fill in the supplier's costs for Margins, as the button does. The change is already live, so this never fails it.
    const changed = review.lines.filter((line) => line.changes.includes("supplier match")).map((line) => line.id);
    try { await recordSupplierCosts(storeId, review.productId, undefined, changed, 8_000); } catch { /* Margins has its own update button. */ }
  }
  return { product_id: review.productId, product_name: review.productName, decision: input.decision === "approve" ? "approved" : "declined", live_product_changed: input.decision === "approve", revision, decided_by: assistant };
}

/** Offers a CJ product's real options on one product: a suggestion when it's live, a saved draft when it isn't. */
export async function offerCjOptions(storeId: string, connectionId: string | null, input: { product_id: string; choices?: Record<string, string[]>; copy_photos?: boolean; note?: string }) {
  const data = await loadStoreEditor(input.product_id, storeId);
  const url = data.variants.map((variant) => variant.supplier_url?.trim() ?? "").find((link) => /^https:\/\/([a-z0-9-]+\.)*cjdropshipping\.com\//i.test(link));
  if (!url) throw new HttpError(400, "No option of this product links to a CJ product page yet. Set supplier_url first.");
  const details = await cjDetailsFromLink(url, false), draft = toDraft(data);
  const lower = (text: string) => text.trim().toLowerCase();
  const wanted = Object.entries(input.choices ?? {});
  for (const [name, values] of wanted) {
    const option = details.optionNames.find((entry) => lower(entry) === lower(name));
    const known = option ? [...new Set(details.variants.map((variant) => lower(variant.options[option])))] : [];
    const missing = values.filter((value) => !known.includes(lower(value)));
    if (!option || missing.length) throw new HttpError(400, `CJ doesn't sell ${option ? `${name} ${missing.join(", ")}` : `a choice called ${name}`}. Read get_cj_product_options first.`);
  }
  const { picked, leftOut } = defaultCjOptions(details, draft, (variant) => wanted.every(([name, values]) => {
    const option = details.optionNames.find((entry) => lower(entry) === lower(name))!;
    return values.some((value) => lower(value) === lower(variant.options[option]));
  }));
  if (!picked.length) throw new HttpError(409, "CJ has none of these options in stock.");
  if (picked.length > MAX_VARIANTS) throw new HttpError(400, `A product can have up to ${MAX_VARIANTS} options. Choose fewer.`);
  let photos: Record<string, string> = {}, photoNote: string | undefined;
  // One photo per first choice (the colour): sizes of one colour look the same.
  const looks = new Map<string, string>();
  for (const variant of picked) { const key = variant.options[details.optionNames[0]] ?? ""; if (variant.image && !looks.has(key)) looks.set(key, variant.image); }
  if (input.copy_photos !== false && looks.size) {
    try { photos = (await importCjPhotos({ productId: data.product.id, supplierUrl: url, images: [...new Set(looks.values())] }, 16, 20_000, storeId)).sources; }
    catch (failure) { photoNote = failure instanceof HttpError ? failure.message : "CJ's photos couldn't be copied."; }
  }
  const same = picked.map((variant) => ({ ...variant, image: looks.get(variant.options[details.optionNames[0]] ?? "") ?? variant.image }));
  const next = applyCjOptions(draft, same, details.variants, url, photos), request = saveRequest(next, data.product.id, data.product.revision, []);
  const costs: Costs = Object.fromEntries(next.variants.map((variant, index) => [variant.id, { cost: same[index].cost, shipping: null }]));
  // US shipping by parcel, as far as the time allows; the rest stays unknown.
  const parcels = [...new Map(same.map((variant) => [variant.parcel, variant.vid])).entries()], started = Date.now(), shipping = new Map<string, number>();
  for (let at = 0; at < parcels.length && Date.now() - started < 12_000; at += 3) {
    const group = parcels.slice(at, at + 3);
    try {
      const { quotes } = await cjQuotes(storeId, details.pid, "US", group.map(([, vid]) => vid));
      for (const [parcel, vid] of group) if (quotes[vid]) shipping.set(parcel, quotes[vid].amount);
    } catch { break; }
  }
  next.variants.forEach((variant, index) => { costs[variant.id].shipping = shipping.get(same[index].parcel) ?? null; });
  // Only the options and the gallery's links to them change; the rest is sent back as it is.
  const document = { ...request, name: data.product.name, slug: data.product.slug, tagline: data.product.tagline, theme: data.product.theme, brand: data.product.brand, policies: data.product.policies };
  const extra = { ...(leftOut.length ? { leftOut, leftOutReason: `A product can have up to ${MAX_VARIANTS} options, so these were left out.` } : {}), ...(photoNote ? { photos: photoNote } : {}) };
  if (data.product.status === "published") return { ...(await suggestChange(storeId, connectionId, document, input.note, costs)), ...extra };
  const saved = await saveStore({ ...document, status: "draft" }, storeId);
  return { applied: true, revision: saved.revision, options: picked.length, ...extra, next: "Saved to the draft. The merchant checks the prices and publishes it." };
}
