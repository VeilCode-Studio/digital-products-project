import "server-only";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { storefrontMediaBase } from "./storefront";
import { listStorefronts } from "./storefronts";
import { normalizeCode, type DiscountCode } from "./discount-codes";
import { siteLink, type SiteProduct, type StoreSite } from "./store-site";
import { subscribeNewsletter } from "./subscribers";
import { getStore } from "./catalog";
import { siteReviews } from "./review-marketing";
import { fullReviewHref, refKey } from "./review-refs";
import { freeShippingWords } from "./free-shipping";
import { parseShippingSettings, shipsTo } from "./shipping-countries";
import { installedApps } from "./workspace-apps";
import { findSale, runningSale } from "./sales";
import { saleRunning, type Sale } from "./sales-shared";
import {
  campaignRunning, fromTemplate, liveProblems, normalizeContent, namesFreeShipping, normalizeRules, templateFor, withFreeShipping,
  type PopupCampaign, type PublicPopup,
} from "./popups-shared";

// Pop-up campaigns, an app (lib/apps.ts "popups"): owners design them in /admin/popups, assistants draft
// them, and storefronts show the live ones (components/storefront-popups.tsx). Counting views, clicks and
// sign-ups happens in one SQL statement; orders are credited through the discount code a pop-up hands out.

const table = () => getSupabase().from("popup_campaigns");
const ID = /^[0-9a-f-]{36}$/i;
const MAX_CAMPAIGNS = 100;

export type PopupStats = { orders: number; revenue: number; currency: string | null };
export type PopupRow = PopupCampaign & { stats: PopupStats };

function hydrate(row: PopupCampaign): PopupCampaign {
  return { ...row, content: normalizeContent(row.content), rules: normalizeRules(row.rules) };
}

export async function listPopups(storeId: string): Promise<PopupRow[]> {
  const { data, error } = await table().select("*").eq("store_id", storeId).order("updated_at", { ascending: false }).limit(MAX_CAMPAIGNS);
  if (error) throw new HttpError(503, "Pop-ups are temporarily unavailable.");
  const rows = ((data ?? []) as PopupCampaign[]).map(hydrate);
  const codes = [...new Set(rows.map((r) => r.discount_code).filter((c): c is string => !!c))];
  const stats = new Map<string, PopupStats>();
  if (codes.length) {
    const { data: orders } = await getSupabase().from("orders").select("discount_code, amount_total, refunded_amount, currency, created_at")
      .eq("store_id", storeId).in("discount_code", codes);
    for (const order of (orders ?? []) as { discount_code: string; amount_total: number | null; refunded_amount: number | null; currency: string | null; created_at: string }[]) {
      const entry = stats.get(order.discount_code) ?? { orders: 0, revenue: 0, currency: order.currency };
      entry.orders++;
      entry.revenue += Math.max(0, (order.amount_total ?? 0) - (order.refunded_amount ?? 0));
      stats.set(order.discount_code, entry);
    }
  }
  return rows.map((r) => ({ ...r, stats: (r.discount_code && stats.get(r.discount_code)) || { orders: 0, revenue: 0, currency: null } }));
}

async function ownPopup(id: unknown, storeId: string) {
  if (typeof id !== "string" || !ID.test(id)) throw new HttpError(400, "Choose a pop-up.");
  const { data, error } = await table().select("*").eq("store_id", storeId).eq("id", id).maybeSingle();
  if (error) throw new HttpError(503, "Pop-ups are temporarily unavailable.");
  if (!data) throw new HttpError(404, "That pop-up no longer exists.");
  return hydrate(data as PopupCampaign);
}

const date = (value: unknown, label: string) => {
  if (value === null || value === undefined || value === "") return null;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `The ${label} date isn't valid.`);
  return d.toISOString();
};

async function checkStorefronts(raw: unknown, storeId: string) {
  if (!Array.isArray(raw)) return [];
  const ids = [...new Set(raw.filter((v): v is string => typeof v === "string" && ID.test(v)).map((v) => v.toLowerCase()))];
  if (!ids.length) return [];
  const own = new Set((await listStorefronts(storeId)).map((s) => s.id));
  const unknown = ids.filter((id) => !own.has(id));
  if (unknown.length) throw new HttpError(400, "One of the chosen storefronts isn't in this workspace.");
  return ids;
}

/** What only the server can see before a pop-up goes live: its code's own limits and end, and the store's real free-shipping amount. */
async function liveChecks(popup: Pick<PopupCampaign, "content" | "discount_code" | "storefront_ids">, storeId: string): Promise<string | null> {
  if (popup.discount_code && popup.content.offer !== "none") {
    const { data } = await getSupabase().from("discount_codes").select("*").eq("store_id", storeId).eq("code", popup.discount_code).maybeSingle();
    const code = data as DiscountCode | null;
    if (!code) return `${popup.discount_code} isn't one of your discount codes any more. Pick another.`;
    if (code.sale_id) return `${code.code} belongs to a sale, which has its own pop-up. Pick another code.`;
    if (code.scope !== "all" && (popup.storefront_ids.length !== 1 || popup.storefront_ids[0] !== code.storefront_id))
      return `${code.code} only works in one storefront. Show this pop-up on that storefront only.`;
    if (popup.content.countdown && !code.expires_at) return `${code.code} has no end date, so a countdown wouldn't be true. Pick a code that ends, turn the countdown off, or run a sale, which ends everything together.`;
  }
  if (namesFreeShipping(popup.content)) {
    const [store, apps, fronts] = await Promise.all([getStore(storeId), installedApps(storeId), listStorefronts(storeId)]);
    const settings = parseShippingSettings(store.shipping_settings);
    const shown = fronts.filter((row) => row.site_published && (!popup.storefront_ids.length || popup.storefront_ids.includes(row.id)));
    if (!shown.some((row) => freeShippingWords(apps.includes("free_shipping") ? row.site_published!.freeShipping : null, !!settings.usFree, false)))
      return "This store has no free-shipping amount yet. Set one in the storefront editor under Free shipping, then turn this on.";
  }
  return null;
}

async function checkCode(raw: unknown, storeId: string) {
  if (raw === null || raw === undefined || raw === "") return null;
  const code = normalizeCode(raw);
  const { data } = await getSupabase().from("discount_codes").select("code").eq("store_id", storeId).eq("code", code).maybeSingle();
  if (!data) throw new HttpError(400, `${code || "That code"} isn't one of your discount codes. Create it under Sales and codes, or pick another.`);
  return code;
}

export type PopupInput = Record<string, unknown>;

/**
 * Creates a draft (from a template, filled in) or updates one by id. A live campaign stays live only while
 * it still passes the go-live checks; otherwise saving pauses nothing but reports what to fix.
 */
export async function savePopup(body: PopupInput, storeId: string, by: "owner" | "assistant" = "owner") {
  const existing = body.id ? await ownPopup(body.id, storeId) : null;
  if (!existing) {
    const { count } = await table().select("id", { count: "exact", head: true }).eq("store_id", storeId);
    if ((count ?? 0) >= MAX_CAMPAIGNS) throw new HttpError(409, `You have ${MAX_CAMPAIGNS} pop-ups. Delete old ones to add more.`);
  }
  // A sale decides these; its pop-up only changes in design here.
  if (existing?.sale_id) body = { ...body, startsAt: undefined, endsAt: undefined, storefrontIds: undefined, discountCode: undefined, priority: undefined,
    ...(body.content ? { content: { ...(body.content as object), offer: existing.content.offer, buttonTarget: existing.content.buttonTarget } } : {}) };
  const base = existing ?? (() => {
    const t = fromTemplate(typeof body.template === "string" ? body.template : "custom");
    return { name: t.name, template: t.template, content: t.content, rules: t.rules, starts_at: t.startsAt, ends_at: t.endsAt, storefront_ids: [], priority: 0, discount_code: null };
  })();
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 80) : base.name;
  const content = normalizeContent(body.content === undefined ? base.content : { ...base.content, ...(body.content as object) });
  const rules = normalizeRules(body.rules === undefined ? base.rules : { ...base.rules, ...(body.rules as object) });
  const startsAt = body.startsAt === undefined ? base.starts_at : date(body.startsAt, "start");
  const endsAt = body.endsAt === undefined ? base.ends_at : date(body.endsAt, "end");
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) throw new HttpError(400, "The end date must be after the start date.");
  const storefrontIds = body.storefrontIds === undefined ? base.storefront_ids : await checkStorefronts(body.storefrontIds, storeId);
  const discountCode = body.discountCode === undefined ? base.discount_code : await checkCode(body.discountCode, storeId);
  const priority = body.priority === undefined ? base.priority : Math.min(100, Math.max(0, Math.round(Number(body.priority) || 0)));
  const fields = { name, content, rules, starts_at: startsAt, ends_at: endsAt, storefront_ids: storefrontIds, discount_code: discountCode, priority, updated_at: new Date().toISOString() };

  if (existing) {
    const problems = existing.status === "live" ? liveProblems({ ...fields }) : [];
    const unseen = existing.status === "live" && !existing.sale_id && !problems.length ? await liveChecks(fields, storeId) : null;
    if (unseen) problems.push(unseen);
    const { data, error } = await table().update({ ...fields, ...(problems.length ? { status: "paused" as const } : {}) })
      .eq("id", existing.id).eq("store_id", storeId).select("*").single();
    if (error || !data) throw new HttpError(500, "The pop-up couldn't be saved. Please try again.");
    return { popup: hydrate(data as PopupCampaign), ...(problems.length ? { paused: problems } : {}) };
  }
  const template = typeof body.template === "string" && templateFor(body.template) ? body.template : "custom";
  const { data, error } = await table().insert({ store_id: storeId, template, status: "draft", created_by: by, ...fields }).select("*").single();
  if (error || !data) throw new HttpError(500, "The pop-up couldn't be saved. Please try again.");
  return { popup: hydrate(data as PopupCampaign) };
}

/** Turns a campaign on (live) or off (paused). Going live checks it's complete. */
export async function setPopupStatus(id: unknown, status: unknown, storeId: string) {
  if (status !== "live" && status !== "paused") throw new HttpError(400, "Choose live or paused.");
  const popup = await ownPopup(id, storeId);
  if (popup.sale_id) throw new HttpError(409, "This pop-up belongs to a sale. Start or stop the sale instead.");
  if (status === "live") {
    const problem = liveProblems(popup)[0] ?? await liveChecks(popup, storeId);
    if (problem) throw new HttpError(409, problem);
  }
  const { data, error } = await table().update({ status, updated_at: new Date().toISOString() }).eq("id", popup.id).eq("store_id", storeId).select("*").single();
  if (error || !data) throw new HttpError(500, "The pop-up couldn't be updated. Please try again.");
  return hydrate(data as PopupCampaign);
}

export async function duplicatePopup(id: unknown, storeId: string) {
  const popup = await ownPopup(id, storeId);
  if (popup.sale_id) throw new HttpError(409, "This pop-up belongs to a sale. Start a new sale to use it again.");
  return savePopup({
    template: popup.template, name: `${popup.name} (copy)`.slice(0, 80), content: popup.content, rules: popup.rules,
    startsAt: popup.starts_at, endsAt: popup.ends_at, storefrontIds: popup.storefront_ids, discountCode: popup.discount_code, priority: popup.priority,
  }, storeId);
}

export async function deletePopup(id: unknown, storeId: string) {
  const popup = await ownPopup(id, storeId);
  if (popup.sale_id) throw new HttpError(409, "This pop-up belongs to a sale. Untick Pop-up in the sale instead.");
  const { error } = await table().delete().eq("id", popup.id).eq("store_id", storeId);
  if (error) throw new HttpError(500, "The pop-up couldn't be deleted. Please try again.");
}

/** Where a pop-up's button goes on this storefront. */
function buttonHref(target: string, site: StoreSite, base: string, products: SiteProduct[]) {
  if (target.startsWith("https://")) return target;
  if (target.startsWith("/")) return `${base}${target === "/" ? "" : target}` || "/";
  if (target.startsWith("product:")) return products.find((p) => p.id === target.slice(8))?.href ?? siteLink("shop", site, base);
  return siteLink(target, site, base);
}

/**
 * The storefront's running pop-ups, ready to render: links resolved, images as public URLs, and the code of
 * an email offer held back until the visitor signs up. Empty when anything can't be read.
 */
export async function livePopupsFor(storeId: string, site: StoreSite & { id?: string | null }, base: string, products: SiteProduct[], running?: Sale | null): Promise<PublicPopup[]> {
  try {
    const [{ data, error }, store, sale] = await Promise.all([
      table().select("*").eq("store_id", storeId).order("priority", { ascending: false }).limit(MAX_CAMPAIGNS),
      getStore(storeId).catch(() => null), running === undefined && site.id ? runningSale(storeId, site.id) : running,
    ]);
    if (error) return [];
    const now = Date.now(), settings = parseShippingSettings(store?.shipping_settings);
    const free = freeShippingWords(site.freeShipping, !!settings.usFree, shipsTo(settings).length > 1);
    // A sale's pop-up shows when the sale runs, whatever its own row says.
    const shown = ((data ?? []) as PopupCampaign[]).map(hydrate).filter((p) => p.sale_id
      ? p.sale_id === sale?.id && sale.parts.includes("popup") && sale.storefront_id === site.id
      : campaignRunning(p, now) && (!p.storefront_ids.length || (site.id && p.storefront_ids.includes(site.id)))).slice(0, 20);
    const named = [...new Set(shown.flatMap((p) => (!p.sale_id && p.content.offer !== "none" && p.discount_code) || []))];
    const { data: codes } = named.length ? await getSupabase().from("discount_codes").select("*").eq("store_id", storeId).in("code", named) : { data: [] };
    // Only this storefront's own products' reviews. Without its review a pop-up still shows, minus the card.
    const reviewed = shown.flatMap((p) => (p.content.layout !== "bar" && p.content.review) || []);
    const reviews = await siteReviews(storeId, site, [{ enabled: true, items: reviewed.map((review) => ({ review })) }]);
    const byCode = new Map(((codes ?? []) as DiscountCode[]).map((code) => [code.code, code]));
    return shown.flatMap((p): PublicPopup[] => {
        const code = !p.sale_id && p.content.offer !== "none" && p.discount_code ? byCode.get(p.discount_code) : null;
        // An offer whose code has ended isn't an offer any more.
        if (code?.expires_at && Date.parse(code.expires_at) <= now) return [];
        if (namesFreeShipping(p.content) && !free) return [];
        const content = free ? withFreeShipping(p.content, free) : p.content;
        // A countdown runs to the moment the price really changes: the sale's end, or the code's.
        const endsAt = p.sale_id ? sale!.ends_at : code ? code.expires_at : p.ends_at;
        const inBag = !!p.sale_id || !!code;
        const product = p.content.productId ? products.find((x) => x.id === p.content.productId) : null;
        const review = p.content.layout !== "bar" && p.content.review ? reviews[refKey(p.content.review)] : null;
        const reviewPage = review && products.find((x) => x.id === review.productId)?.href;
        const link = p.content.buttonLabel ? buttonHref(p.content.buttonTarget, site, base, products) : null;
        return [{
          id: p.id, priority: p.priority, endsAt, content: { ...content, countdown: content.countdown && !!endsAt }, rules: p.rules,
          code: p.content.offer === "code" ? p.sale_id ? sale!.code : p.discount_code : null,
          ...(inBag ? { bagCode: true } : {}),
          imageUrl: p.content.imagePath ? storefrontMediaBase() + p.content.imagePath : null,
          product: product ? { name: product.name, href: product.href, image: product.image, price: product.price, currency: product.currency } : null,
          review: review && reviewPage ? { ...review, href: fullReviewHref(reviewPage, review.id) } : null,
          // The code comes along, ready in the bag.
          buttonHref: link && inBag && p.content.offer === "code" && !link.startsWith("https://") ? withCode(link, p.sale_id ? sale!.code : p.discount_code!) : link,
          pageHrefs: Object.fromEntries(p.rules.productIds.flatMap((id) => { const href = products.find((x) => x.id === id)?.href; return href ? [[id, href]] : []; })),
        }];
      });
  } catch {
    return [];
  }
}

function withCode(href: string, code: string) {
  const [path, hash] = href.split("#");
  return `${path}${path.includes("?") ? "&" : "?"}code=${encodeURIComponent(code)}${hash ? `#${hash}` : ""}`;
}

/** A storefront counts a view or a click. Ignored unless the campaign is live in this workspace. */
export async function countPopup(id: unknown, storeId: unknown, kind: unknown) {
  if (typeof id !== "string" || !ID.test(id) || typeof storeId !== "string" || !ID.test(storeId)) return;
  if (kind !== "view" && kind !== "click") return;
  await getSupabase().rpc("popup_campaign_count", { p_id: id, p_store: storeId, p_kind: kind });
}

/** The email offer: adds the visitor to the list (double opt-in) and returns the campaign's code. */
export async function popupSignup(body: Record<string, unknown>, storeId: string) {
  if (typeof body.website === "string" && body.website.trim()) return { ok: true, code: null };
  const popup = await ownPopup(body.popupId, storeId).catch(() => null);
  const sale = popup?.sale_id ? await findSale(storeId, popup.sale_id).catch(() => null) : null;
  if (!popup || popup.content.offer !== "email" || (popup.sale_id ? !sale || !saleRunning(sale) || !sale.parts.includes("popup") : !campaignRunning(popup))) throw new HttpError(410, "This offer has ended.");
  await subscribeNewsletter({ email: body.email, storefrontId: body.storefrontId }, storeId, "popup");
  await getSupabase().rpc("popup_campaign_count", { p_id: popup.id, p_store: storeId, p_kind: "signup" });
  return { ok: true, code: popup.discount_code };
}
