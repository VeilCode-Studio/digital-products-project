// The editor's working copy of a store, and its conversion to the save request. Inputs hold what
// the owner typed (prices as "49.99", days as "7"); toSaveRequest converts and validates them with
// the same functions the server uses, so most problems show before anything is sent.
import { parseStorePage, storePageReadiness, StorePageError, SECTION_LABELS, type StorePage } from "@/lib/store-page";
import { BrandError, parseBrand, type ThemeId } from "@/lib/store-themes";
import { POLICY_KINDS, readinessTab, storeReadinessProblems, type PolicyKind } from "@/lib/store-policies";
import { combinationKey, combinations, moneyInput, parseMoney, parseShippingProfile, parseVariants, StoreInputError, type ProfileInput, type VariantInput } from "@/lib/store-input";
import type { StoreEditorData } from "@/lib/manage-stores";
import type { OwnKey } from "@/lib/store-details";
import type { UsRule } from "@/lib/shipping-countries";
import { describePageError } from "./section-specs";
import { galleryLinkProblems, relinkGallery } from "@/lib/product-gallery";

export type OptionDraft = { name: string; values: string[] };
export type VariantDraft = {
  id: string; options: Record<string, string>; price: string; compareAt: string; sku: string;
  image: string | null; supplierUrl: string; supplierSku: string; active: boolean;
  /** Units in stock as typed; empty when not counted. stockSeen is the count loaded from the database. */
  stock: string; stockSeen: number | null;
  /** What one costs the merchant and what sending it costs them, as typed; empty when not known. The Seen ones are what's saved. */
  cost: string; costSeen: number | null; shipping: string; shippingSeen: number | null; costSource: VariantInput["cost_source"];
};
type CostFields = Pick<VariantDraft, "cost" | "costSeen" | "shipping" | "shippingSeen" | "costSource">;
const NO_COST: CostFields = { cost: "", costSeen: null, shipping: "", shippingSeen: null, costSource: null };
export type RateDraft = { id: string; market: "US" | "GB"; name: string; amount: string; minDays: string; maxDays: string; active: boolean };
export type ProfileDraft = { id: string; name: string; rates: RateDraft[]; usedBy: { id: string; name: string }[] };
export type PoliciesDraft = {
  sellerName: string; sellerAddress: string; processingMin: string; processingMax: string; returnWindowDays: string;
  returnShippingPaidBy: "customer" | "store"; refundDays: string; lostParcelDays: string; responseTime: string; governingLaw: string;
  extra: Record<PolicyKind, string>;
};
export type Draft = {
  name: string; slug: string; tagline: string; status: "draft" | "published"; theme: ThemeId;
  brand: { name: string; logoPath: string | null; faviconPath?: string | null; accent: string | null; supportEmail: string; tiktokPixelId: string; metaPixelId: string; look?: import("@/lib/store-site").SiteLook | null };
  page: StorePage; options: OptionDraft[]; variants: VariantDraft[];
  shippingProfileId: string | null; profiles: ProfileDraft[]; policies: PoliciesDraft;
  /** What this product sets itself instead of following its storefront (lib/store-details.ts). */
  own?: OwnKey[];
  /** Who pays US delivery; null follows the account's setting. */
  usShipping?: UsRule | null;
};
export type TabId = "product" | "page" | "brand" | "shipping" | "policies" | "media" | "search" | "publish";

const numberText = (value: unknown, fallback: number) => String(typeof value === "number" && Number.isInteger(value) ? value : fallback);

/** Colour first, then size, then the rest alphabetically: the order the storefront shows them in. */
function optionRank(name: string) {
  const key = name.toLowerCase();
  return key === "color" || key === "colour" ? 0 : key === "size" ? 1 : 2;
}

/** Option names (in storefront order) and their values (in variant order). */
export function optionsFromVariants(variants: { options: Record<string, string> }[]): OptionDraft[] {
  const options: OptionDraft[] = [];
  for (const variant of variants) {
    for (const [name, value] of Object.entries(variant.options)) {
      let option = options.find((entry) => entry.name === name);
      if (!option) options.push(option = { name, values: [] });
      if (!option.values.includes(value)) option.values.push(value);
    }
  }
  return options.sort((a, b) => optionRank(a.name) - optionRank(b.name) || a.name.localeCompare(b.name));
}

/** Policy settings as the form holds them. */
export function policiesDraft(raw: Record<string, unknown>): PoliciesDraft {
  const processing = (raw.processingDays && typeof raw.processingDays === "object" ? raw.processingDays : {}) as Record<string, unknown>;
  const extra = (raw.extra && typeof raw.extra === "object" ? raw.extra : {}) as Record<string, unknown>;
  return {
    sellerName: typeof raw.sellerName === "string" ? raw.sellerName : "", sellerAddress: typeof raw.sellerAddress === "string" ? raw.sellerAddress : "",
    processingMin: numberText(processing.min, 1), processingMax: numberText(processing.max, 3),
    returnWindowDays: numberText(raw.returnWindowDays, 30), returnShippingPaidBy: raw.returnShippingPaidBy === "store" ? "store" : "customer",
    refundDays: numberText(raw.refundDays, 5), lostParcelDays: numberText(raw.lostParcelDays, 14),
    responseTime: typeof raw.responseTime === "string" && raw.responseTime ? raw.responseTime : "within 1–2 business days",
    governingLaw: typeof raw.governingLaw === "string" ? raw.governingLaw : "",
    extra: Object.fromEntries(POLICY_KINDS.map((kind) => [kind, typeof extra[kind] === "string" ? extra[kind] : ""])) as Record<PolicyKind, string>,
  };
}

export function toDraft(data: StoreEditorData): Draft {
  const { product } = data;
  return {
    name: product.name, slug: product.slug, tagline: product.tagline, status: product.status, theme: product.theme,
    brand: { name: product.brand.name, logoPath: product.brand.logoPath, faviconPath: product.brand.faviconPath ?? null, accent: product.brand.accent, supportEmail: product.brand.supportEmail ?? "", tiktokPixelId: product.brand.tiktokPixelId ?? "", metaPixelId: product.brand.metaPixelId ?? "", ...(product.brand.look ? {look:product.brand.look} : {}) },
    page: product.page,
    options: optionsFromVariants(data.variants),
    variants: data.variants.map((variant) => ({
      id: variant.id, options: variant.options, price: moneyInput(variant.price_amount), compareAt: moneyInput(variant.compare_at_amount),
      sku: variant.sku ?? "", image: variant.image_path, supplierUrl: variant.supplier_url ?? "", supplierSku: variant.supplier_sku ?? "", active: variant.active,
      stock: variant.stock === null || variant.stock === undefined ? "" : String(variant.stock), stockSeen: variant.stock ?? null,
      ...savedCost(variant),
    })),
    shippingProfileId: product.shippingProfileId,
    profiles: data.profiles.map((profile) => ({
      id: profile.id, name: profile.name, usedBy: profile.usedBy,
      rates: profile.rates.map((rate) => ({ id: rate.id, market: rate.market, name: rate.name, amount: moneyInput(rate.amount), minDays: String(rate.min_days), maxDays: String(rate.max_days), active: rate.active })),
    })),
    policies: policiesDraft(product.policies),
    own: product.ownDetails ?? [], usShipping: product.usShipping ?? null,
  };
}

/**
 * New variant rows after the options change. Existing rows keep their id and details when their
 * combination survives; a row gains a new option value when an option is added; new combinations
 * copy the closest existing row's prices and supplier details.
 */
export function regenerateVariants(options: OptionDraft[], variants: VariantDraft[]): VariantDraft[] {
  const usable = options.map((option) => ({ name: option.name.trim(), values: option.values })).filter((option) => option.name && option.values.length);
  if (!usable.length) return variants.length ? [{ ...variants[0], options: {} }] : [];
  const taken = new Set<string>();
  const contains = (combo: Record<string, string>, variant: VariantDraft) => Object.entries(variant.options).every(([name, value]) =>
    Object.entries(combo).some(([comboName, comboValue]) => comboName.toLowerCase() === name.toLowerCase() && comboValue.toLowerCase() === value.toLowerCase()));
  return combinations(usable).map((combo) => {
    const key = combinationKey(combo);
    const exact = variants.find((variant) => !taken.has(variant.id) && combinationKey(variant.options) === key);
    const closest = exact ?? variants.find((variant) => !taken.has(variant.id) && contains(combo, variant)) ?? variants.find((variant) => contains(combo, variant));
    if (closest && !taken.has(closest.id)) { taken.add(closest.id); return { ...closest, options: combo }; }
    const template = closest ?? variants[0];
    return { ...(template ?? blankVariant()), id: crypto.randomUUID(), options: combo, sku: "", active: true, stockSeen: null,
      // A CJ SKU names one exact option with its own price, so a new choice never borrows another's.
      ...(/cjdropshipping\.com\//i.test(template?.supplierUrl ?? "") ? { supplierSku: "", ...NO_COST } : template?.supplierSku.startsWith("printful:") ? NO_COST : { costSeen: null, shippingSeen: null, costSource: null }) };
  });
}

export function blankVariant(): VariantDraft {
  return { id: crypto.randomUUID(), options: {}, price: "", compareAt: "", sku: "", image: null, supplierUrl: "", supplierSku: "", active: true, stock: "", stockSeen: null, ...NO_COST };
}
export function blankRate(): RateDraft {
  return { id: crypto.randomUUID(), market: "US", name: "", amount: "0", minDays: "7", maxDays: "12", active: true };
}

const wholeOrNull = (value: string) => /^\d{1,4}$/.test(value.trim()) ? Number(value.trim()) : null;

export function variantInputs(draft: Draft) {
  return draft.variants.map((variant) => ({
    id: variant.id, options: variant.options, sku: variant.sku, image_path: variant.image, active: variant.active,
    supplier_url: variant.supplierUrl, supplier_sku: variant.supplierSku,
    price_amount: parseMoney(variant.price), compare_at_amount: variant.compareAt.trim() ? parseMoney(variant.compareAt) : null,
    stock: stockInput(variant.stock), stock_seen: variant.stockSeen,
    unit_cost: costInput(variant.cost), unit_cost_seen: variant.costSeen, supplier_shipping: costInput(variant.shipping), supplier_shipping_seen: variant.shippingSeen,
  }));
}
/** Typed stock: empty is "not counted"; anything else not a whole number is sent as-is for the checks to report. */
export function stockInput(text: string): number | null {
  const value = text.trim().replace(/,/g, "");
  return value ? (/^\d{1,7}$/.test(value) ? Number(value) : NaN) : null;
}
/** A typed cost: empty is "not known", and anything that isn't an amount is sent as-is for the checks to report. */
export const costInput = (text: string): number | null => text.trim() ? parseMoney(text) : null;
export function savedCost(row: Pick<VariantInput, "unit_cost" | "supplier_shipping" | "cost_source">): CostFields {
  const cost = row.unit_cost ?? null, shipping = row.supplier_shipping ?? null;
  return { cost: moneyInput(cost), costSeen: cost, shipping: moneyInput(shipping), shippingSeen: shipping, costSource: row.cost_source ?? null };
}
/** This option is now a different supplier item, so what the last one cost says nothing about it. What's typed next, or the supplier's own price, takes its place. */
export const rematched = (variant: VariantDraft, supplierSku: string): VariantDraft =>
  variant.supplierSku.trim().toLowerCase() === supplierSku.trim().toLowerCase() ? { ...variant, supplierSku } : { ...variant, supplierSku, cost: "", shipping: "", costSource: null };
/** Costs given outside the variant's own boxes: in the profit table, or when asked before publishing. */
export function withGivenCosts(draft: Draft, costs: { id: string; cost: string; shipping: string }[]): Draft {
  const given = new Map(costs.map((entry) => [entry.id, entry]));
  return { ...draft, variants: draft.variants.map((variant) => { const entry = given.get(variant.id); return entry ? { ...variant, ...(entry.cost ? { cost: entry.cost } : {}), ...(entry.shipping ? { shipping: entry.shipping } : {}) } : variant; }) };
}
/** The merchant typed this option's cost, so the supplier's own price must not replace it. */
export const typedCost = (variant: VariantDraft) => { const cost = costInput(variant.cost); return cost !== null && cost !== variant.costSeen; };

/** After a save, the stock and costs that were sent are what the database holds. What was typed meanwhile still waits for the next save. */
export function settleSaved(draft: Draft, sent: Draft = draft, costsSaved = true): Draft {
  const saved = new Map(sent.variants.map((variant) => [variant.id, variant]));
  return { ...draft, variants: draft.variants.map((now) => {
    const variant = saved.get(now.id);
    if (!variant) return now;
    const cost = costInput(variant.cost), shipping = costInput(variant.shipping), typed = cost !== variant.costSeen || shipping !== variant.shippingSeen;
    return { ...now, stockSeen: stockInput(variant.stock), ...(costsSaved ? { costSeen: cost, shippingSeen: shipping, costSource: !typed ? variant.costSource : cost === null && shipping === null ? null : "manual" as const } : {}) };
  }) };
}
export type SavedCost = Pick<VariantInput, "id" | "unit_cost" | "supplier_shipping" | "cost_source">;
/** The costs the database holds now. A figure being typed stays as typed. */
export function withSavedCosts(draft: Draft, costs: SavedCost[]): Draft {
  const rows = new Map(costs.map((row) => [row.id, row]));
  return { ...draft, variants: draft.variants.map((variant) => {
    const row = rows.get(variant.id);
    if (!row) return variant;
    const saved = savedCost(row);
    return { ...variant, ...saved,
      ...(costInput(variant.cost) === variant.costSeen ? {} : { cost: variant.cost }), ...(costInput(variant.shipping) === variant.shippingSeen ? {} : { shipping: variant.shipping }) };
  }) };
}
/** A draft kept by this browser, whose costs the owner hadn't touched, shows the ones saved since. */
export function restoredDraft(baseline: Draft, kept: Draft): Draft {
  const whole = { ...baseline, ...kept, variants: kept.variants.map((variant) => ({ ...NO_COST, ...variant })) };
  return withSavedCosts(whole, baseline.variants.map((variant) => ({ id: variant.id, unit_cost: variant.costSeen, supplier_shipping: variant.shippingSeen, cost_source: variant.costSource })));
}
export function profileInput(profile: ProfileDraft) {
  return {
    id: profile.id, name: profile.name,
    rates: profile.rates.map((rate) => ({ id: rate.id, market: rate.market, name: rate.name, amount: parseMoney(rate.amount), min_days: wholeOrNull(rate.minDays), max_days: wholeOrNull(rate.maxDays), active: rate.active })),
  };
}
export function policiesInput(policies: PoliciesDraft) {
  return {
    sellerName: policies.sellerName, sellerAddress: policies.sellerAddress,
    processingDays: { min: wholeOrNull(policies.processingMin), max: wholeOrNull(policies.processingMax) },
    returnWindowDays: wholeOrNull(policies.returnWindowDays), returnShippingPaidBy: policies.returnShippingPaidBy,
    refundDays: wholeOrNull(policies.refundDays), lostParcelDays: wholeOrNull(policies.lostParcelDays),
    responseTime: policies.responseTime, governingLaw: policies.governingLaw,
    extra: Object.fromEntries(Object.entries(policies.extra).filter(([, paragraph]) => paragraph.trim())),
  };
}

export type Problem = { tab: TabId; text: string; section?: number };

type GalleryLink = { name: string; value: string };
/** The page with its gallery's colour links changed: kept in step as options are renamed or removed. */
export function relinkPage(page: StorePage, change: (link: GalleryLink) => GalleryLink | null): StorePage {
  return {
    ...page,
    sections: page.sections.map((section) => section.type === "hero" && section.data.media.some((entry) => entry.forOption)
      ? { ...section, data: { ...section.data, media: relinkGallery(section.data.media, change) } } : section),
  };
}

/** Problems that stop a save, each tied to the tab where it can be fixed. */
export function saveProblems(draft: Draft, storeId: string, productId: string, changedProfiles: ProfileDraft[]): Problem[] {
  const problems: Problem[] = [];
  if (!draft.name.trim()) problems.push({ tab: "product", text: "Add a product name." });
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(draft.slug) || draft.slug.length > 80) problems.push({ tab: "product", text: "The store URL can use lowercase letters, numbers and single hyphens." });
  try { parseVariants(variantInputs(draft), storeId, productId); } catch (error) {
    if (error instanceof StoreInputError) problems.push({ tab: "product", text: error.message }); else throw error;
  }
  const hero = draft.page.sections.find((section) => section.type === "hero");
  if (hero?.type === "hero") {
    const links = galleryLinkProblems(hero.data.media, draft.options);
    if (links.unnamed.length) problems.push({ tab: "product", text: links.unnamed[0] });
    if (links.stale.length) problems.push({ tab: "media", text: links.stale[0] });
  }
  try { parseStorePage(draft.page, storeId, productId); } catch (error) {
    if (!(error instanceof StorePageError)) throw error;
    const described = describePageError(error.message, draft.page, SECTION_LABELS);
    problems.push({ tab: /^page\.(?:seo|google)/.test(error.message) ? "search" : error.message.startsWith("page.freeShipping") ? "shipping" : "page", text: described.text, section: described.section });
  }
  try { parseBrand({ ...draft.brand, supportEmail: draft.brand.supportEmail || null, tiktokPixelId: draft.brand.tiktokPixelId || null, metaPixelId: draft.brand.metaPixelId || null }, storeId, productId); } catch (error) {
    if (error instanceof BrandError) problems.push({ tab: "brand", text: error.message }); else throw error;
  }
  for (const profile of changedProfiles) {
    try { parseShippingProfile(profileInput(profile)); } catch (error) {
      if (error instanceof StoreInputError) problems.push({ tab: "shipping", text: error.message }); else throw error;
    }
  }
  return problems;
}

/** What still stands between this draft and a published store (the server checks again). */
export function publishProblems(draft: Draft, storeId: string, productId: string, sharedSupportEmail: string | null = null): Problem[] {
  let pageProblems: string[] = [];
  try { pageProblems = storePageReadiness(parseStorePage(draft.page, storeId, productId), draft.variants.some((variant) => variant.active && !!variant.image)); } catch { pageProblems = ["Fix the problems on the Page tab."]; }
  const profile = draft.profiles.find((entry) => entry.id === draft.shippingProfileId);
  const usRates = profile?.rates.filter((rate) => rate.market === "US" && rate.active).length ?? 0;
  // The server stamps the version and date; checking with them in place names the missing field.
  const policies = { ...policiesInput(draft.policies), version: 1, updatedAt: "2000-01-01" };
  const problems = storeReadinessProblems({
    pageProblems, activeVariants: draft.variants.filter((variant) => variant.active).length, usRates,
    supportEmail: draft.brand.supportEmail.trim() || sharedSupportEmail, policies,
  });
  const tabFor = (text: string): TabId => { const tab = readinessTab(text); return tab === "publish" ? "policies" : tab; };
  return problems.map((text) => ({ tab: tabFor(text), text }));
}

export function saveRequest(draft: Draft, productId: string, revision: number, changedProfiles: ProfileDraft[], status = draft.status) {
  return {
    action: "save", id: productId, revision, status,
    name: draft.name, slug: draft.slug, tagline: draft.tagline, theme: draft.theme,
    brand: { ...draft.brand, supportEmail: draft.brand.supportEmail.trim() || null, tiktokPixelId: draft.brand.tiktokPixelId.trim() || null, metaPixelId: draft.brand.metaPixelId.trim() || null },
    page: draft.page, variants: variantInputs(draft) as unknown as VariantInput[],
    profiles: changedProfiles.map(profileInput) as unknown as ProfileInput[], shippingProfileId: draft.shippingProfileId,
    policies: policiesInput(draft.policies), ownDetails: draft.own ?? [], usShipping: draft.usShipping ?? null,
  };
}
