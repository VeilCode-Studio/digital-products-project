import "server-only";
import { getSupabase } from "./supabase";
import { readAll, readAllIn } from "./read-all";
import { HttpError } from "./http";
import { listProducts } from "./catalog";
import { listStorefronts, publishedSite } from "./storefronts";
import { saleTarget, saleUrl } from "./link-destinations";
import { storefrontMediaBase, variantLabel } from "./storefront";
import { parseStorePage, discountedUnit } from "./store-page";
import { deliveryTerms } from "./delivery-terms";
import { deliveryCharged, unitMargin } from "./unit-margin";
import { paymentContext, stripeLivemode } from "./payment-connections";
import { installedApps } from "./workspace-apps";
import { codeProblem, normalizeCode, parseOffer } from "./discount-codes";
import { bundleOffers, closeCheckouts } from "./bag-codes";
import { coveredProducts, type Offer } from "./code-scope";
import { parseScope } from "./code-targets";
import { DEFAULT_CONTENT, DEFAULT_RULES, normalizeContent, normalizeRules, type PopupCampaign, type PopupContent } from "./popups-shared";
import { createShortLink, linkAddresses, updateShortLink } from "./short-links";
import { normalizeSlug } from "./short-link-rules";
import type { CatalogProduct, ProductVariant } from "./catalog.types";
import type { EmailCampaign, ShortLink } from "./database.types";
import type { StoreSite } from "./store-site";
import {
  draftTexts, followTexts, SALE_EYEBROW, SALE_PARTS, saleOver, saleRunning, saleState, saleOffer, suggestCode, whatIsOnSale,
  type LiveSale, type Sale, type SaleFacts, type SalePart, type SaleProfit, type SaleProfitRow, type SaleResults, type SaleState, type SaleTexts,
} from "./sales-shared";

// Run a sale once (/admin/discounts). The sale is the only truth: storefronts, the bag, checkout, the short link
// and the campaign sender all read it live, and its pop-up, code, email and link rows are kept in step for their
// own pages. Nothing in a storefront's design is changed, so its own announcement returns when the sale is over.

const table = () => getSupabase().from("sales");
const ID = /^[0-9a-f-]{36}$/i;
const DAY = 86_400_000;
const DOWN = "Sales are temporarily unavailable. Please try again.";

async function ownSale(id: unknown, storeId: string): Promise<Sale> {
  if (typeof id !== "string" || !ID.test(id)) throw new HttpError(400, "Choose a sale.");
  const { data, error } = await table().select("*").eq("store_id", storeId).eq("id", id).maybeSingle();
  if (error) throw new HttpError(503, DOWN);
  if (!data) throw new HttpError(404, "That sale no longer exists.");
  return data as Sale;
}
/** A sale by id for the things that belong to it, or null. */
export async function findSale(storeId: string, id: string | null | undefined): Promise<Sale | null> {
  if (!id) return null;
  const { data, error } = await table().select("*").eq("store_id", storeId).eq("id", id).maybeSingle();
  if (error) throw new HttpError(503, DOWN);
  return (data as Sale | null) ?? null;
}

type Parts = { popup: PopupCampaign | null; email: EmailCampaign | null; link: ShortLink | null };
async function partsOf(sale: Pick<Sale, "id" | "store_id" | "link_id">): Promise<Parts> {
  const db = getSupabase();
  const [popup, email, link] = await Promise.all([
    db.from("popup_campaigns").select("*").eq("store_id", sale.store_id).eq("sale_id", sale.id).maybeSingle(),
    db.from("email_campaigns").select("*").eq("store_id", sale.store_id).eq("sale_id", sale.id).maybeSingle(),
    sale.link_id ? db.from("short_links").select("*").eq("store_id", sale.store_id).eq("id", sale.link_id).maybeSingle() : { data: null, error: null },
  ]);
  if (popup.error || email.error || link.error) throw new HttpError(503, DOWN);
  const row = popup.data as PopupCampaign | null;
  return { popup: row && { ...row, content: normalizeContent(row.content), rules: normalizeRules(row.rules) }, email: email.data as EmailCampaign | null, link: link.data as ShortLink | null };
}

// ---------- The words ----------

type Named = { name: string; collections: { id: string; name: string }[] };
const siteOf = (row: { site_draft: StoreSite | null; site_published: StoreSite | null }): Named => ({
  name: row.site_published?.name ?? row.site_draft?.name ?? "Storefront",
  collections: [...(row.site_published?.collections ?? []), ...(row.site_draft?.collections ?? [])],
});
const factsOf = (sale: Sale, site: Named, products: { id: string; name: string }[]): SaleFacts => ({
  offer: saleOffer(sale), what: whatIsOnSale(sale, site.collections, products), code: sale.code, endsAt: sale.ends_at,
  timeZone: sale.time_zone, storeName: site.name, emailFirst: sale.email_first,
});
const textsOf = (sale: Sale, { popup, email }: Parts, fallback: SaleTexts): SaleTexts => ({
  announcement: sale.announcement || fallback.announcement,
  countdownLabel: sale.countdown_label || fallback.countdownLabel,
  popupHeading: popup?.content.heading || fallback.popupHeading,
  popupBody: popup?.content.body ?? fallback.popupBody,
  popupSuccess: popup?.content.successBody || fallback.popupSuccess,
  emailSubject: email?.subject || fallback.emailSubject,
  emailBody: email?.body || fallback.emailBody,
});
const LIMITS: Record<keyof SaleTexts, number> = { announcement: 180, countdownLabel: 80, popupHeading: 120, popupBody: 400, popupSuccess: 300, emailSubject: 150, emailBody: 10_000 };
function typedTexts(raw: unknown): Partial<SaleTexts> {
  const given = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries((Object.keys(LIMITS) as (keyof SaleTexts)[]).flatMap((key) => {
    const value = given[key];
    return typeof value === "string" ? [[key, value.replace(/\r\n/g, "\n").trim().slice(0, LIMITS[key])]] : [];
  }));
}

// ---------- Reading ----------

export type SaleRow = Sale & { state: SaleState; storefront: string; what: string; offer: string; results: SaleResults; emailStatus: EmailCampaign["status"] | null; linkUrl: string | null };

/** Every sale, newest first, or just the one given. */
export async function listSales(storeId: string, only?: string): Promise<SaleRow[]> {
  const failed = () => new HttpError(503, DOWN);
  const sales = await readAll<Sale>((from, to) => { const mine = table().select("*").eq("store_id", storeId); return (only ? mine.eq("id", only) : mine).order("created_at", { ascending: false }).order("id").range(from, to); }, failed);
  if (!sales.length) return [];
  const db = getSupabase(), ids = sales.map((sale) => sale.id);
  const [fronts, products, popups, emails, links, addresses] = await Promise.all([
    listStorefronts(storeId), listProducts(false, undefined, storeId),
    readAllIn<PopupCampaign>(ids, (part, from, to) => db.from("popup_campaigns").select("*").eq("store_id", storeId).in("sale_id", part).order("id").range(from, to), failed),
    readAllIn<EmailCampaign>(ids, (part, from, to) => db.from("email_campaigns").select("*").eq("store_id", storeId).in("sale_id", part).order("id").range(from, to), failed),
    readAllIn<ShortLink>(ids, (part, from, to) => db.from("short_links").select("*").eq("store_id", storeId).in("sale_id", part).order("id").range(from, to), failed),
    linkAddresses(storeId),
  ]);
  const popupOf = new Map(popups.map((row) => [row.sale_id, row])), emailOf = new Map(emails.map((row) => [row.sale_id, row])), linkOf = new Map(links.map((row) => [row.id, row]));
  const parts = new Map(sales.map((sale) => [sale.id, {
    popup: popupOf.get(sale.id) ?? null, email: emailOf.get(sale.id) ?? null, link: (sale.link_id && linkOf.get(sale.link_id)) || null,
  }]));
  const results = await saleResults(sales, parts, storeId);
  return sales.map((sale) => {
    const front = fronts.find((row) => row.id === sale.storefront_id), site = front ? siteOf(front) : { name: "Deleted storefront", collections: [] };
    const { email, link } = parts.get(sale.id)!;
    return {
      ...sale, state: saleState(sale), storefront: site.name, what: whatIsOnSale(sale, site.collections, products), offer: saleOffer(sale),
      results: results.get(sale.id)!, emailStatus: email?.status ?? null, linkUrl: link ? addresses.address(link) : null,
    };
  });
}

/** Views, sign-ups, orders and revenue for each sale. An order that used the code and came through the link counts once. */
async function saleResults(sales: Sale[], parts: Map<string, Parts>, storeId: string): Promise<Map<string, SaleResults>> {
  const db = getSupabase(), out = new Map<string, SaleResults>();
  const started = sales.filter((sale) => sale.started_at);
  type Paid = { id: string; stripe_session_id: string; discount_code: string | null; amount_total: number | null; discount_amount: number | null; refunded_amount: number | null; currency: string | null; created_at: string };
  const columns = "id, stripe_session_id, discount_code, amount_total, discount_amount, refunded_amount, currency, created_at";
  let coded: Paid[] = [];
  const linked = new Map<string, string[]>(), bySession = new Map<string, Paid>();
  if (started.length) {
    const failed = () => new HttpError(503, DOWN);
    coded = await readAllIn<Paid>(started.map((sale) => sale.code), (part, from, to) => db.from("orders").select(columns).eq("store_id", storeId).in("discount_code", part).order("id").range(from, to), failed);
    const slugs = started.flatMap((sale) => parts.get(sale.id)?.link?.slug ?? []);
    if (slugs.length) {
      const visits = await readAllIn<{ link_slug: string; stripe_session_id: string }>(slugs, (part, from, to) => db.from("checkouts").select("link_slug, stripe_session_id").eq("store_id", storeId).in("link_slug", part).not("stripe_session_id", "is", null).order("id").range(from, to), failed);
      for (const row of visits) linked.set(row.link_slug, [...(linked.get(row.link_slug) ?? []), row.stripe_session_id]);
      const sessions = [...linked.values()].flat();
      for (let start = 0; start < sessions.length; start += 200) {
        const { data: orders, error: unread } = await db.from("orders").select(columns).eq("store_id", storeId).in("stripe_session_id", sessions.slice(start, start + 200));
        if (unread) throw new HttpError(503, DOWN);
        for (const order of (orders ?? []) as Paid[]) bySession.set(order.stripe_session_id, order);
      }
    }
  }
  for (const sale of sales) {
    const { popup, email, link } = parts.get(sale.id)!;
    const orders = new Map<string, Paid>();
    if (sale.started_at) {
      for (const order of coded) if (order.discount_code === sale.code) orders.set(order.id, order);
      // The link keeps working after the sale, so only what it brought in while the sale ran is the sale's.
      const from = Date.parse(sale.starts_at), to = Date.parse(sale.stopped_at ?? sale.ends_at);
      for (const session of link ? linked.get(link.slug) ?? [] : []) {
        const order = bySession.get(session), at = order ? Date.parse(order.created_at) : 0;
        if (order && at >= from && at <= to) orders.set(order.id, order);
      }
    }
    const paid = [...orders.values()], currency = paid[0]?.currency ?? null, same = paid.filter((order) => order.currency === currency);
    out.set(sale.id, {
      popupViews: popup?.views ?? 0, linkClicks: link?.clicks ?? 0, views: (popup?.views ?? 0) + (link?.clicks ?? 0), signups: popup?.signups ?? 0,
      orders: paid.length, currency,
      revenue: same.reduce((sum, order) => sum + Math.max(0, (order.amount_total ?? 0) - (order.refunded_amount ?? 0)), 0),
      discounted: same.reduce((sum, order) => sum + (order.discount_code === sale.code ? order.discount_amount ?? 0 : 0), 0),
      emailsSent: email?.sent_count ?? 0,
    });
  }
  return out;
}

export type SaleDetail = SaleRow & {
  texts: SaleTexts; linkSlug: string; popupId: string | null; emailId: string | null;
  /** The pop-up's design as saved, for the preview. */
  popupContent: PopupContent | null;
  /** The email already went out, and the sale has changed since. */
  emailOutdated: boolean;
};
export async function getSale(id: unknown, storeId: string): Promise<SaleDetail> {
  const sale = await ownSale(id, storeId);
  const row = (await listSales(storeId, sale.id))[0];
  if (!row) throw new HttpError(404, "That sale no longer exists.");
  const [parts, fronts, products] = await Promise.all([partsOf(sale), listStorefronts(storeId), listProducts(false, undefined, storeId)]);
  const front = fronts.find((entry) => entry.id === sale.storefront_id);
  const texts = textsOf(sale, parts, draftTexts(factsOf(sale, front ? siteOf(front) : { name: row.storefront, collections: [] }, products)));
  return { ...row, texts, linkSlug: parts.link?.slug ?? "", popupId: parts.popup?.id ?? null, popupContent: parts.popup?.content ?? null, emailId: parts.email?.id ?? null, emailOutdated: emailOutdated(sale, parts.email) };
}
/** Compared with what the email says, so a change that is put back needs no warning. */
function emailOutdated(sale: Sale, email: EmailCampaign | null) {
  if (!email || email.status === "draft") return false;
  const said = email.sale_facts;
  return !!said && (said.offer !== saleOffer(sale) || said.endsAt !== (sale.stopped_at ?? sale.ends_at) || said.scope !== scopeKey(sale));
}
const scopeKey = (sale: Pick<Sale, "scope" | "collection_id" | "product_ids">) => [sale.scope, sale.collection_id ?? "", ...[...sale.product_ids].sort()].join(":");
export const saleSaid = (sale: Sale) => ({ offer: saleOffer(sale), endsAt: sale.ends_at, scope: scopeKey(sale) });

// ---------- Profit ----------

function heroImage(product: CatalogProduct) {
  if (product.kind === "digital") return product.cover_path ? `/api/products/${encodeURIComponent(product.id)}/cover/${product.revision}${product.status === "draft" ? "?preview=1" : ""}` : null;
  try {
    const hero = parseStorePage(product.page, product.store_id, product.id).sections.find((section) => section.type === "hero");
    const image = hero?.type === "hero" ? hero.data.media.find((item) => item.kind === "image") : undefined;
    return image ? storefrontMediaBase() + image.path : null;
  } catch { return null; }
}

type Target = Offer & Pick<Sale, "scope" | "storefront_id" | "collection_id" | "product_ids">;
/**
 * What one sale of each product leaves with the offer applied: after the supplier's cost and delivery, and card
 * fees (lib/unit-margin.ts). An amount off comes off the whole order, so one unit on its own is the worst case.
 */
export async function saleProfit(target: Target, storeId: string): Promise<SaleProfit> {
  const front = (await listStorefronts(storeId)).find((row) => row.id === target.storefront_id);
  const site = front?.site_published ?? front?.site_draft;
  if (!site) return { rows: [], losses: 0, unknown: 0, lowest: null };
  const covered = coveredProducts(target, site);
  const products = (await listProducts(false, undefined, storeId)).filter((product) => covered.has(product.id) && product.storefront_id === front!.id && product.status === "published");
  if (!products.length) return { rows: [], losses: 0, unknown: 0, lowest: null };
  const [{ data, error }, terms] = await Promise.all([
    getSupabase().from("product_variants").select("*").eq("store_id", storeId).eq("active", true).in("product_id", products.map((product) => product.id)).order("position"),
    deliveryTerms(storeId, products),
  ]);
  if (error) throw new HttpError(503, "Your costs couldn't be read. Please try again.");
  const variants = (data ?? []) as ProductVariant[];
  const off = (amount: number, currency: string) => target.percent_off ? amount - Math.round((amount * target.percent_off) / 100) : target.currency === currency ? Math.max(0, amount - (target.amount_off ?? 0)) : amount;
  const rows = products.flatMap((product): SaleProfitRow[] => {
    const base = { productId: product.id, name: product.name, image: heroImage(product), currency: product.currency };
    if (product.kind === "digital") {
      if (!product.price_amount) return [];
      const salePrice = off(product.price_amount, product.currency), after = unitMargin(salePrice, 0, 0), before = unitMargin(product.price_amount, 0, 0).profit;
      const profit = salePrice > 0 ? after.profit : 0;
      return [{ ...base, option: null, options: 1, price: product.price_amount, salePrice, before, after: profit, margin: after.margin, problem: (profit ?? 0) <= 0 ? "loss" : null, bundle: null }];
    }
    const deals = bundleOffers(product);
    const options = variants.filter((variant) => variant.product_id === product.id).map((variant) => {
      const at = (price: number, quantity: number) => {
        const delivery = terms(product.id, price * quantity);
        const goods = off(price * quantity, product.currency);
        if (variant.unit_cost === null || variant.unit_cost === undefined) return null;
        const shipping = variant.supplier_shipping === null || variant.supplier_shipping === undefined ? null : variant.supplier_shipping;
        const charged = deliveryCharged(delivery, shipping);
        // A free or fully discounted item still costs what it costs.
        return goods > 0 ? unitMargin(goods, variant.unit_cost * quantity, shipping, charged).profit : -(variant.unit_cost * quantity) - (shipping ?? 0);
      };
      const price = variant.price_amount, salePrice = off(price, product.currency), after = at(price, 1);
      const paidBy = terms(product.id, price).paidBy;
      const undelivered = (variant.supplier_shipping === null || variant.supplier_shipping === undefined) && paidBy !== "buyer";
      const known = unitMargin(price, variant.unit_cost, variant.supplier_shipping, deliveryCharged(terms(product.id, price), variant.supplier_shipping));
      const bundle = deals.flatMap((deal) => {
        const profit = at(discountedUnit(price, deal), deal.quantity);
        return deal.quantity > 1 && profit !== null ? [{ quantity: deal.quantity, after: profit }] : [];
      }).sort((a, b) => a.after - b.after)[0] ?? null;
      const problem: SaleProfitRow["problem"] = after === null ? "cost" : after <= 0 || (bundle && bundle.after <= 0) ? "loss" : undelivered ? "delivery" : null;
      return { option: variantLabel(variant.options ?? {}) || null, price, salePrice, before: known.profit, after, margin: after !== null && salePrice > 0 ? after / salePrice : null, problem, bundle: bundle && after !== null && bundle.after < after ? bundle : null };
    });
    if (!options.length) return [];
    // One line per product: an option with a problem first, then the one that leaves the least.
    const rank = { loss: 0, cost: 1, delivery: 2 };
    const worst = [...options].sort((a, b) => (a.problem ? rank[a.problem] : 3) - (b.problem ? rank[b.problem] : 3) || (a.after ?? 0) - (b.after ?? 0))[0];
    return [{ ...base, ...worst, option: options.length > 1 ? worst.option : null, options: options.length }];
  });
  const known = rows.flatMap((row) => (row.after === null ? [] : [row.after]));
  return {
    rows: rows.sort((a, b) => Number(!a.problem) - Number(!b.problem) || (a.after ?? -Infinity) - (b.after ?? -Infinity)),
    losses: rows.filter((row) => row.problem === "loss").length, unknown: rows.filter((row) => row.problem === "cost" || row.problem === "delivery").length,
    lowest: known.length ? Math.min(...known) : null,
  };
}

/** The same check for an offer that isn't saved yet, while the owner is choosing it. */
export async function checkProfit(body: Record<string, unknown>, storeId: string) {
  const target = await parseScope(body, storeId);
  return saleProfit({ ...parseOffer(body), ...target }, storeId);
}

// ---------- Saving ----------

const when = (value: unknown, label: string) => {
  const at = typeof value === "string" ? new Date(value) : null;
  if (!at || Number.isNaN(at.getTime())) throw new HttpError(400, `Choose when the sale ${label}.`);
  return at.toISOString();
};
const zone = (value: unknown, fallback: string) => {
  if (typeof value !== "string" || !value || value.length > 60) return fallback;
  try { new Intl.DateTimeFormat("en-US", { timeZone: value }); return value; } catch { return fallback; }
};

async function checkParts(raw: unknown, storeId: string, by: "owner" | "assistant") {
  const parts = SALE_PARTS.filter((part) => Array.isArray(raw) && raw.includes(part));
  const apps = await installedApps(storeId);
  if (parts.includes("popup") && !apps.includes("popups")) throw new HttpError(409, by === "assistant" ? "The pop-up part needs the Pop-ups app, which this workspace hasn't installed." : "Install the Pop-ups app to add a pop-up.");
  if (parts.includes("countdown") && !apps.includes("countdown")) throw new HttpError(409, by === "assistant" ? "The countdown part needs the Sale countdown app, which this workspace hasn't installed." : "Install the Sale countdown app to add a countdown.");
  return parts;
}

/** Creates a sale as a draft, or changes one. Changing a running sale changes every part of it at once. */
export async function saveSale(body: Record<string, unknown>, storeId: string, by: "owner" | "assistant" = "owner"): Promise<SaleDetail> {
  const existing = body.id ? await ownSale(body.id, storeId) : null;
  if (existing && saleOver(existing)) throw new HttpError(409, "This sale is over, so it's kept as a record. Start a new one instead.");
  const begun = existing?.status === "on";
  if (begun && by === "assistant") throw new HttpError(409, "This sale has been started. Only the owner can change it, in the dashboard.");
  const { storefront, ...target } = await parseScope(existing ? {
    scope: body.scope ?? existing.scope, storefrontId: begun ? existing.storefront_id : body.storefrontId ?? existing.storefront_id,
    collectionId: body.collectionId ?? existing.collection_id, productIds: body.productIds ?? existing.product_ids,
  } : body, storeId);
  const offer = existing && body.value === undefined ? { percent_off: existing.percent_off, amount_off: existing.amount_off, currency: existing.currency } : parseOffer(body);
  const code = begun ? existing.code : normalizeCode(body.code) || existing?.code || suggestCode(offer);
  const problem = codeProblem(code);
  if (problem) throw new HttpError(400, problem);
  const running = begun && Date.parse(existing.starts_at) <= Date.now();
  const starts_at = running ? existing.starts_at : when(body.startsAt ?? existing?.starts_at, "starts");
  const ends_at = when(body.endsAt ?? existing?.ends_at, "ends");
  if (Date.parse(ends_at) <= Date.parse(starts_at)) throw new HttpError(400, "The end must be after the start.");
  if (begun && Date.parse(ends_at) <= Date.now()) throw new HttpError(400, "Choose an end in the future, or press Stop sale to end it now.");
  if (Date.parse(ends_at) > Date.now() + 366 * DAY) throw new HttpError(400, "A sale can run for up to a year.");
  const parts = body.parts === undefined && existing ? existing.parts : await checkParts(body.parts, storeId, by);
  const site = siteOf(storefront), products = await listProducts(false, undefined, storeId);
  const autoName = (of: Parameters<typeof saleOffer>[0], store: string) => `${saleOffer(of)} at ${store}`.slice(0, 60);
  const before = existing && siteOf((await listStorefronts(storeId)).find((row) => row.id === existing.storefront_id) ?? storefront);
  // A name PodStore wrote follows the offer; one the owner typed stays.
  const typed = (typeof body.name === "string" && body.name.replace(/\s+/g, " ").trim().slice(0, 60)) || existing?.name;
  const name = typed && !(existing && before && typed === autoName(existing, before.name)) ? typed : autoName(offer, site.name);

  const taken = async () => {
    const { data } = await getSupabase().from("discount_codes").select("id, sale_id").eq("store_id", storeId).eq("code", code).maybeSingle();
    return !!data && (!existing || (data as { sale_id: string | null }).sale_id !== existing.id);
  };
  if (await taken()) throw new HttpError(409, `${code} is already one of your codes. Pick another word for this sale.`);

  const next: Sale = {
    ...(existing ?? { id: "", announcement: "", countdown_label: "", link_id: null, status: "draft" as const, created_by: by, started_at: null, stopped_at: null, created_at: "" }),
    store_id: storeId, name, ...offer, ...target, code, starts_at, ends_at, parts,
    time_zone: zone(body.timeZone, existing?.time_zone ?? "UTC"), email_first: body.emailFirst === undefined ? existing?.email_first ?? false : body.emailFirst === true, updated_at: new Date().toISOString(),
  };
  const facts = factsOf(next, site, products);
  const linked: Parts = existing ? await partsOf(existing) : { popup: null, email: null, link: null };
  let texts = draftTexts(facts);
  if (existing && before) {
    const was = factsOf(existing, before, products);
    texts = followTexts(was, facts, textsOf(existing, linked, draftTexts(was)));
  }
  texts = { ...texts, ...Object.fromEntries(Object.entries(typedTexts(body.texts)).filter(([, value]) => value)) };

  const fields = {
    storefront_id: next.storefront_id, name, ...offer, scope: next.scope, collection_id: next.collection_id, product_ids: next.product_ids, code, starts_at, ends_at,
    time_zone: next.time_zone, parts, announcement: texts.announcement, countdown_label: texts.countdownLabel, email_first: next.email_first, updated_at: next.updated_at,
  };
  const { data, error } = existing
    ? await table().update(fields).eq("id", existing.id).eq("store_id", storeId).eq("status", existing.status).select("*").maybeSingle()
    : await table().insert({ ...fields, store_id: storeId, status: "draft", created_by: by }).select("*").single();
  if (error?.code === "PT409") throw new HttpError(409, "Another sale already runs in this storefront at that time. Change the dates, or stop that one first.");
  if (error) throw new HttpError(503, "The sale couldn't be saved. Please try again.");
  if (!data) throw new HttpError(409, "This sale was started or stopped a moment ago. Reload the page to see it.");
  let sale = data as Sale;
  try {
    await syncCode(sale);
    sale = await syncParts(sale, linked, texts, body.linkSlug);
  } catch (failure) {
    // A brand-new sale that couldn't get its code or link is taken back whole, so trying again starts clean.
    if (!existing) {
      if (sale.link_id) await getSupabase().from("short_links").delete().eq("store_id", storeId).eq("id", sale.link_id);
      await table().delete().eq("id", sale.id).eq("store_id", storeId);
    }
    throw failure;
  }
  // Checkouts opened at the old price or with the old end are closed; shoppers get a fresh one from their bag.
  if (begun && (saleOffer(existing) !== saleOffer(sale) || existing.ends_at !== sale.ends_at || scopeKey(existing) !== scopeKey(sale))) await closeCheckouts(storeId, sale.code);
  return getSale(sale.id, storeId);
}

/** The sale's code, kept in step for the codes list. The bag and checkout read the sale itself (lib/bag-codes.ts). */
async function syncCode(sale: Sale) {
  const db = getSupabase();
  const row = {
    code: sale.code, percent_off: sale.percent_off, amount_off: sale.amount_off, currency: sale.currency, starts_at: sale.starts_at, expires_at: sale.ends_at,
    active: sale.status === "on", scope: sale.scope, storefront_id: sale.storefront_id, collection_id: sale.collection_id, product_ids: sale.product_ids, label: sale.name, updated_at: new Date().toISOString(),
  };
  const { data, error: unread } = await db.from("discount_codes").select("id").eq("store_id", sale.store_id).eq("sale_id", sale.id).maybeSingle();
  if (unread) throw new HttpError(503, "The sale's code couldn't be saved. Please try again.");
  const { error } = data
    ? await db.from("discount_codes").update(row).eq("store_id", sale.store_id).eq("sale_id", sale.id)
    : await db.from("discount_codes").insert({ ...row, store_id: sale.store_id, sale_id: sale.id, max_redemptions: null, stripe_coupon_id: null, stripe_promotion_code_id: null, stripe_account_id: null, livemode: stripeLivemode() });
  if (error?.code === "23505") throw new HttpError(409, `${sale.code} is already one of your codes. Pick another word for this sale.`);
  if (error) throw new HttpError(503, "The sale's code couldn't be saved. Please try again.");
}

async function syncParts(sale: Sale, { popup, email, link }: Parts, texts: SaleTexts, slug: unknown): Promise<Sale> {
  const db = getSupabase(), has = (part: SalePart) => sale.parts.includes(part), now = new Date().toISOString();
  const failed = (error: unknown, what: string) => { if (error) throw new HttpError(503, `The ${what} couldn't be saved. Please try again.`); };
  const scoped = <T extends { eq(column: string, value: string): T }>(query: T) => query.eq("store_id", sale.store_id).eq("sale_id", sale.id);

  if (has("popup")) {
    const content = normalizeContent({
      ...(popup?.content ?? { ...DEFAULT_CONTENT, eyebrow: SALE_EYEBROW, buttonLabel: "Shop the sale", countdown: true }),
      heading: texts.popupHeading, body: texts.popupBody, successBody: texts.popupSuccess, buttonTarget: saleTarget(sale), offer: sale.email_first ? "email" : "code",
      ...(sale.email_first ? { buttonLabel: popup && popup.content.offer === "email" ? popup.content.buttonLabel : "Show me the code" } : popup?.content.offer === "email" ? { buttonLabel: "Shop the sale" } : {}),
    });
    const row = { name: sale.name, content, starts_at: sale.starts_at, ends_at: sale.ends_at, storefront_ids: [sale.storefront_id], discount_code: sale.code, status: sale.status === "on" ? "live" as const : popup ? popup.status === "live" ? "paused" as const : popup.status : "draft" as const, updated_at: now };
    const saved = popup ? await scoped(db.from("popup_campaigns").update(row) as never as Query) : await db.from("popup_campaigns").insert({ ...row, store_id: sale.store_id, sale_id: sale.id, template: "custom", rules: { ...DEFAULT_RULES, delaySeconds: 4 }, created_by: sale.created_by, priority: 100 });
    failed(saved.error, "pop-up");
  } else if (popup) {
    // Its views stay in the results once shoppers have seen it.
    failed((await scoped((popup.views ? db.from("popup_campaigns").update({ status: "paused", updated_at: now }) : db.from("popup_campaigns").delete()) as never as Query)).error, "pop-up");
  }

  if (has("email")) {
    if (!email || email.status === "draft") {
      const row = { subject: texts.emailSubject, body: texts.emailBody, button_label: "Shop the sale", button_url: await emailLink(sale), audience: { lists: ["digital", "physical", "other"] as ("digital" | "physical" | "other")[], buyersOnly: false, brands: [sale.storefront_id] }, updated_at: now };
      const saved = email
        // The list the owner picked on the Email campaigns page is kept, within this storefront.
        ? await scoped(db.from("email_campaigns").update({ ...row, ...(email.button_url ? {} : { button_label: row.button_url ? row.button_label : null }), audience: email.audience ? { ...email.audience, brands: [sale.storefront_id] } : row.audience }) as never as Query)
        : await db.from("email_campaigns").insert({ ...row, button_label: row.button_url ? row.button_label : null, store_id: sale.store_id, sale_id: sale.id });
      failed(saved.error, "email");
    }
  } else if (email?.status === "draft") failed((await scoped(db.from("email_campaigns").delete() as never as Query)).error, "email");

  if (has("link")) {
    const active = sale.status === "on";
    // People may already have the link once the sale has started, so its word stays.
    const wanted = typeof slug === "string" && slug.trim() && !(link && active) ? normalizeSlug(slug) : "";
    if (link) {
      if ((wanted && wanted !== link.slug) || link.active !== active || link.storefront_id !== sale.storefront_id)
        await updateShortLink({ id: link.id, ...(wanted ? { slug: wanted } : {}), destination: `sale:${sale.id}`, active }, sale.store_id);
      return sale;
    }
    const made = await newLink(sale, wanted);
    const { data, error } = await table().update({ link_id: made.id }).eq("id", sale.id).eq("store_id", sale.store_id).select("*").single();
    failed(error, "short link");
    return data as Sale;
  }
  if (link) {
    // A link that was never shared goes; one people have clicked stays, and opens the storefront.
    if (sale.status === "draft" && !link.clicks) failed((await db.from("short_links").delete().eq("store_id", sale.store_id).eq("id", link.id)).error, "short link");
    else await updateShortLink({ id: link.id, active: false }, sale.store_id);
  }
  return sale;
}
type Query = PromiseLike<{ error: { message: string } | null }> & { eq(column: string, value: string): Query };

/** A link for the sale, off until it starts. Without a word from the owner, the code in small letters, or the next free one. */
async function newLink(sale: Sale, wanted: string) {
  const base = wanted || normalizeSlug(sale.code) || "sale";
  const tries = wanted ? [wanted] : [base, `${base}-sale`, `${base}-${sale.id.slice(0, 4)}`];
  for (const [index, slug] of tries.entries()) {
    try { return await createShortLink({ slug, source: "other", label: sale.name, destination: `sale:${sale.id}`, active: sale.status === "on" }, sale.store_id); }
    catch (error) { if (index === tries.length - 1 || !(error instanceof HttpError)) throw error; }
  }
  throw new HttpError(409, "Choose another word for the short link.");
}

/** Email buttons need an https address. */
const emailLink = async (sale: Sale) => { const url = await saleUrl(sale); return url?.startsWith("https://") ? url : null; };

// ---------- Starting, stopping, deleting ----------

/** Turns a sale on. It runs between its dates; every part starts with it, except the email, which the owner sends. */
export async function startSale(body: Record<string, unknown>, storeId: string): Promise<SaleDetail> {
  const sale = await ownSale(body.id, storeId);
  if (sale.status !== "draft") throw new HttpError(409, "This sale has already been started.");
  if (Date.parse(sale.ends_at) < Date.now() + 30 * 60_000) throw new HttpError(409, "Choose an end at least half an hour from now.");
  await checkParts(sale.parts, storeId, "owner");
  if (!sale.parts.length) throw new HttpError(409, "Choose at least one place for the sale to appear.");
  const site = await publishedSite(storeId, sale.storefront_id).catch(() => null);
  if (!site) throw new HttpError(409, "Publish this storefront before starting a sale in it.");
  if (site.checkoutEnabled === false) throw new HttpError(409, "This storefront is a showroom, so nothing can be bought in it yet.");
  if (sale.scope === "collection" && !site.collections.some((entry) => entry.id === sale.collection_id)) throw new HttpError(409, "Publish the storefront again first, so shoppers can see this collection.");
  // Without payments a code would lead nowhere.
  await paymentContext(storeId);
  const profit = await saleProfit(sale, storeId);
  if (!profit.rows.length) throw new HttpError(409, "None of the products in this sale can be bought yet. Publish them first.");
  if ((profit.losses || profit.unknown) && body.acknowledged !== true)
    throw new HttpError(409, profit.losses ? "Some products would lose money in this sale. Check them, then start it anyway or change the offer." : "The cost of some products isn't known, so this sale could lose money. Check them first.", { error_code: "SALE_PROFIT_CHECK", losses: profit.losses, unknown: profit.unknown });
  const now = new Date().toISOString();
  const { data, error } = await table().update({
    // "Now" in the form is a few minutes old by the time Start is pressed.
    status: "on", started_at: now, ...(Date.parse(sale.starts_at) < Date.now() ? { starts_at: now } : {}), updated_at: now,
  }).eq("id", sale.id).eq("store_id", storeId).eq("status", "draft").select("*").maybeSingle();
  if (error?.code === "PT409") throw new HttpError(409, "Another sale already runs in this storefront at that time. Change the dates, or stop that one first.");
  if (error) throw new HttpError(503, "The sale couldn't be started. Please try again.");
  if (!data) throw new HttpError(409, "This sale has already been started.");
  await follow(data as Sale);
  return getSale(sale.id, storeId);
}

/** Ends a sale now, everywhere at once. The code is refused from this moment and unpaid checkouts holding it are closed. */
export async function stopSale(id: unknown, storeId: string): Promise<SaleDetail> {
  const sale = await ownSale(id, storeId);
  if (sale.status !== "on" || saleOver(sale)) throw new HttpError(409, "This sale isn't running.");
  const now = new Date().toISOString();
  const { data, error } = await table().update({ status: "stopped", stopped_at: now, updated_at: now }).eq("id", sale.id).eq("store_id", storeId).eq("status", "on").select("*").maybeSingle();
  if (error) throw new HttpError(503, "The sale couldn't be stopped. Please try again.");
  if (data) await Promise.all([follow(data as Sale), closeCheckouts(storeId, sale.code)]);
  return getSale(sale.id, storeId);
}

/** The parts' own rows, after the sale itself has changed. Shoppers already follow the sale, so a hiccup here only delays what those pages show. */
async function follow(sale: Sale) {
  try {
    const parts = await partsOf(sale);
    await syncCode(sale);
    await syncParts(sale, parts, textsOf(sale, parts, draftTexts({ offer: saleOffer(sale), what: "", code: sale.code, endsAt: sale.ends_at, timeZone: sale.time_zone, storeName: "", emailFirst: sale.email_first })), null);
  } catch (error) { console.error("Sale parts not updated", { saleId: sale.id, error: error instanceof Error ? error.message.slice(0, 200) : "" }); }
}

/** Only a sale that never started can be deleted; the rest are kept with their results. */
export async function deleteSale(id: unknown, storeId: string) {
  const sale = await ownSale(id, storeId);
  if (sale.status !== "draft") throw new HttpError(409, "A sale that has been started is kept with its results.");
  const { error } = await table().delete().eq("id", sale.id).eq("store_id", storeId).eq("status", "draft");
  if (error) throw new HttpError(503, "The sale couldn't be deleted. Please try again.");
  if (sale.link_id) await getSupabase().from("short_links").delete().eq("store_id", storeId).eq("id", sale.link_id);
}

// ---------- On the storefront ----------

/** The sale running in a storefront right now, or null. The database allows one at a time. */
export async function runningSale(storeId: string, storefrontId: string, now = Date.now()): Promise<Sale | null> {
  const at = new Date(now).toISOString();
  const { data, error } = await table().select("*").eq("store_id", storeId).eq("storefront_id", storefrontId).eq("status", "on").gte("ends_at", at);
  if (error) return null;
  return ((data ?? []) as Sale[]).find((sale) => saleRunning(sale, now)) ?? null;
}
/** The bars a running sale puts above the storefront. */
export const liveSale = (sale: Sale | null, apps: readonly string[]): LiveSale | null => sale && {
  announcement: sale.parts.includes("announcement") ? sale.announcement || null : null,
  countdown: sale.parts.includes("countdown") && apps.includes("countdown") ? sale.countdown_label || "Sale ends in" : null,
  endsAt: sale.ends_at,
};
