// Short links (supabase/migrations/20261119000000_short_links.sql): readable links like /lamp for
// videos and captions. A visit redirects to the product with UTM tags, logs the click, and leaves a
// first-party cookie so the checkout it leads to (and so the sale) is credited to the link.
import "server-only";
import { getSupabase } from "./supabase";
import { STORE_ID } from "./store-config";
import { HttpError } from "./http";
import { getEnv } from "./env";
import { isBot, type SitePlace } from "./visitor";
import { landingStorefront, linkChoices, parseTarget } from "./link-destinations";
import { targetValue, type LinkChoice } from "./link-choices";
import type { ShortLink } from "./database.types";
import { LINK_SOURCES, SLUG_PATTERN, normalizeSlug, slugProblem, type LinkSource } from "./short-link-rules";
export { LINK_SOURCES, SLUG_PATTERN, normalizeSlug, slugProblem, suggestSlugs, type LinkSource } from "./short-link-rules";
export type { ShortLink } from "./database.types";

export const LINK_COOKIE = "pod_link";
export const LINK_COOKIE_DAYS = 30;
/** PodStore's address for links: the short-link domain when one is set up. Stores with their own domain use that instead. */
export function shortLinkBase() {
  const configured = process.env.SHORT_LINK_BASE_URL?.trim();
  const base = configured && /^https:\/\/[a-z0-9.-]+$/i.test(configured.replace(/\/$/, "")) ? configured.replace(/\/$/, "") : getEnv().APP_URL.replace(/\/$/, "");
  return base;
}

export async function listShortLinks(storeId = STORE_ID): Promise<ShortLink[]> {
  const { data, error } = await getSupabase().from("short_links").select("*").eq("store_id", storeId).order("created_at", { ascending: false }).limit(500);
  if (error) throw new Error("Could not load short links", { cause: error });
  return (data ?? []) as ShortLink[];
}

/** The link behind a word, paused or not: the workspace's own on its domains, or whoever holds it on PodStore's address. */
export async function findLink(slug: string, storeId?: string): Promise<ShortLink | null> {
  const query = getSupabase().from("short_links").select("*").eq("slug", slug);
  const { data, error } = await (storeId ? query.eq("store_id", storeId) : query.eq("on_platform", true)).maybeSingle();
  if (error) throw new Error("Could not load the short link");
  return (data as ShortLink | null) ?? null;
}

/** Every link's full address, and the choices it can be pointed at. */
export async function linkAddresses(storeId: string) {
  const platform = shortLinkBase(), choices = await linkChoices(storeId, platform);
  const byValue = new Map(choices.map((choice) => [choice.value, choice]));
  const main = byValue.get("home")!;
  const choiceFor = (link: Parameters<typeof targetValue>[0]): LinkChoice => byValue.get(targetValue(link)) ?? (link.storefront_id ? byValue.get(`storefront:${link.storefront_id}`) : undefined) ?? main;
  return {
    platform, choices, choiceFor,
    /** Where a link can be shared from, or null when its word belongs to another merchant until a domain is connected again. */
    address(link: Pick<ShortLink, "slug" | "on_platform"> & Parameters<typeof targetValue>[0]) {
      const { base } = choiceFor(link);
      return base === platform && !link.on_platform ? null : `${base}/${link.slug}`;
    },
  };
}

function linkInput(body: Record<string, unknown>) {
  const slug = typeof body.slug === "string" ? normalizeSlug(body.slug) : "";
  const source = LINK_SOURCES.includes(body.source as LinkSource) ? body.source as LinkSource : "tiktok";
  const label = typeof body.label === "string" ? body.label.replace(/\s+/g, " ").trim().slice(0, 80) || null : null;
  return { slug, source, label };
}
/** `destination` is a choice from lib/link-choices.ts; `productId` is the older form, a product or "home". */
const destinationOf = (body: Record<string, unknown>) =>
  body.destination ?? (typeof body.productId === "string" && body.productId && body.productId !== "home" ? `product:${body.productId}` : "home");
const takenElsewhere = (slug: string) => new HttpError(409, `/${slug} is taken by another store on PodStore's address. Try another word, or connect your own web address to use any word you like.`);

export async function createShortLink(body: Record<string, unknown>, storeId = STORE_ID) {
  const input = linkInput(body), problem = slugProblem(input.slug);
  if (problem) throw new HttpError(400, problem);
  const target = await parseTarget(destinationOf(body), storeId);
  const row = { ...input, ...target, store_id: storeId, ...(body.active === false ? { active: false } : {}) };
  const insert = (on_platform: boolean) => getSupabase().from("short_links").insert({ ...row, on_platform }).select("*").single();
  let { data, error } = await insert(true);
  if (error?.code === "23505") {
    if (await findLink(input.slug, storeId)) throw new HttpError(409, `/${input.slug} is already one of your links. Try another.`);
    // Another merchant has this word on PodStore's address. On the store's own domain it's still free.
    if (!(await linkAddresses(storeId)).address({ ...row, on_platform: false })) throw takenElsewhere(input.slug);
    ({ data, error } = await insert(false));
  }
  if (error || !data) throw new Error("Could not create the short link");
  return data as ShortLink;
}

export async function updateShortLink(body: Record<string, unknown>, storeId = STORE_ID) {
  const id = typeof body.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null;
  if (!id) throw new HttpError(400, "Choose a link.");
  const changes: Partial<ShortLink> = { updated_at: new Date().toISOString() };
  if (typeof body.active === "boolean") changes.active = body.active;
  const retarget = "destination" in body || "productId" in body;
  if (retarget || "label" in body || "source" in body || "slug" in body) {
    const { data: current, error: readError } = await getSupabase().from("short_links").select("*").eq("store_id", storeId).eq("id", id).maybeSingle();
    if (readError) throw new Error("Could not load the short link");
    if (!current) throw new HttpError(404, "That link no longer exists.");
    const input = linkInput({ slug: current.slug, source: current.source, label: current.label, ...body });
    // A link made before its word was set aside keeps working and can still be changed.
    const problem = input.slug === current.slug ? null : slugProblem(input.slug);
    if (problem) throw new HttpError(400, problem);
    Object.assign(changes, input, retarget ? await parseTarget(destinationOf(body), storeId) : {});
    const next = { ...(current as ShortLink), ...changes };
    if (retarget && !next.on_platform && !(await linkAddresses(storeId)).address(next)) throw takenElsewhere(next.slug);
  }
  const { data, error } = await getSupabase().from("short_links").update(changes).eq("store_id", storeId).eq("id", id).select("*").maybeSingle();
  if (error?.code === "23505") throw new HttpError(409, "That link is already taken. Try another.");
  if (error) throw new Error("Could not update the short link");
  if (!data) throw new HttpError(404, "That link no longer exists.");
  return data as ShortLink;
}

export async function deleteShortLink(body: Record<string, unknown>, storeId = STORE_ID) {
  const id = typeof body.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null;
  if (!id) throw new HttpError(400, "Choose a link.");
  const { error } = await getSupabase().from("short_links").delete().eq("store_id", storeId).eq("id", id);
  if (error) throw new Error("Could not delete the short link");
  return { deleted: id };
}

/** The page a link opens, with the UTM tags that say it came from this link. */
export function trackedUrl(link: Pick<ShortLink, "slug" | "source">, landing: string) {
  const url = new URL(landing);
  for (const [key, value] of Object.entries({ utm_source: link.source, utm_medium: link.source === "other" ? "referral" : "social", utm_campaign: "short-link", utm_content: link.slug })) url.searchParams.set(key, value);
  return url;
}

/** Coarse, cookie-free context for a click: country from the edge, device and in-app browser from the user agent. */
export function clickContext(headers: Headers) {
  const agent = headers.get("user-agent") ?? "";
  const country = (headers.get("x-vercel-ip-country") ?? "").toUpperCase();
  const device = /iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(agent) ? "tablet" : /Mobi|iPhone|Android/i.test(agent) ? "mobile" : "desktop";
  const inApp = /musical_ly|BytedanceWebview|TikTok/i.test(agent) ? "tiktok" : /Instagram/i.test(agent) ? "instagram" : /FBAN|FBAV|FB_IAB/i.test(agent) ? "facebook" : null;
  // Link previews and crawlers shouldn't count as people.
  return { country: /^[A-Z]{2}$/.test(country) ? country : null, device, inApp, bot: isBot(agent) } as const;
}

export async function recordClick(linkId: string, context: ReturnType<typeof clickContext>) {
  const { error } = await getSupabase().rpc("record_short_link_click", { p_link_id: linkId, p_country: context.country, p_device: context.device, p_in_app: context.inApp });
  if (error) console.error("Short link click not recorded", error.message?.slice(0, 200) ?? "");
}

/** The cookie's value: the word, and whose it is, since two merchants can use the same word on their own domains. */
export const linkTag = (link: Pick<ShortLink, "slug" | "store_id">) => `${link.slug}.${link.store_id.slice(0, 8)}`;
/** The link a visitor arrived through, from the cookie set on redirect, for tagging their checkout. */
export function linkFromCookie(header: string | null) {
  const match = header?.match(new RegExp(`(?:^|;\\s*)${LINK_COOKIE}=([a-z0-9-]{2,32})(\\.[0-9a-f]{8})?(?:;|$)`));
  return match && SLUG_PATTERN.test(match[1]) ? match[1] + (match[2] ?? "") : null;
}
/**
 * The link to credit for a visit or a sale in this store. Null when it opens another store, the merchant's own or
 * somebody else's: a shopper who followed it there and came here later didn't come here because of it.
 */
export async function creditedLink(tag: string | null | undefined, { storeId, storefrontId }: SitePlace) {
  const [slug, owner] = (tag ?? "").split(".");
  if (!slug || (owner && !storeId.startsWith(owner))) return null;
  try {
    const link = await findLink(slug, storeId);
    return link && (await landingStorefront(storeId, link)) === storefrontId ? slug : null;
  } catch (error) {
    // Attribution never blocks a sale.
    console.error("Short link attribution skipped", error instanceof Error ? error.message.slice(0, 200) : "");
    return null;
  }
}
/** Credits a bag's checkout to the link the shopper arrived through. The first link it was tagged with stays. */
export async function tagCheckoutLink(checkoutId: unknown, storeId: unknown, storefrontId: unknown, cookieHeader: string | null) {
  if (typeof checkoutId !== "string" || typeof storeId !== "string") return;
  const slug = await creditedLink(linkFromCookie(cookieHeader), { storeId, storefrontId: typeof storefrontId === "string" ? storefrontId : null });
  if (!slug) return;
  // Attribution never blocks a sale.
  const { error } = await getSupabase().from("checkouts").update({ link_slug: slug }).eq("id", checkoutId).eq("store_id", storeId).is("link_slug", null);
  if (error) console.error("Short link attribution skipped", error.message?.slice(0, 200) ?? "");
}

export type LinkStats = { orders: number; revenue: number; currency: string | null; clicks7d: number };

/** Orders and revenue credited to each link (via the checkouts it tagged), and clicks in the last week. */
export async function linkStats(links: ShortLink[], storeId = STORE_ID): Promise<Map<string, LinkStats>> {
  const stats = new Map<string, LinkStats>(links.map((link) => [link.slug, { orders: 0, revenue: 0, currency: null, clicks7d: 0 }]));
  if (!links.length) return stats;
  if (links.some(link => link.store_id !== storeId)) throw new HttpError(403, "These links belong to another workspace.");
  const db = getSupabase();
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [checkouts, clicks] = await Promise.all([
    db.from("checkouts").select("link_slug, stripe_session_id").eq("store_id", storeId).not("link_slug", "is", null).not("stripe_session_id", "is", null).order("created_at", { ascending: false }).limit(5000),
    db.from("short_link_clicks").select("link_id").in("link_id", links.map((link) => link.id)).gte("created_at", since).limit(20000),
  ]);
  if (checkouts.error || clicks.error) throw new Error("Could not load short link results", { cause: checkouts.error ?? clicks.error });
  const bySlug = new Map(links.map((link) => [link.id, link.slug]));
  for (const click of (clicks.data ?? []) as { link_id: string }[]) { const entry = stats.get(bySlug.get(click.link_id) ?? ""); if (entry) entry.clicks7d += 1; }
  const sessionToSlug = new Map(((checkouts.data ?? []) as { link_slug: string; stripe_session_id: string }[]).map((row) => [row.stripe_session_id, row.link_slug]));
  const sessions = [...sessionToSlug.keys()];
  for (let start = 0; start < sessions.length; start += 200) {
    const { data, error } = await db.from("orders").select("stripe_session_id, amount_total, currency").eq("store_id", storeId).in("stripe_session_id", sessions.slice(start, start + 200));
    if (error) throw new Error("Could not load short link sales", { cause: error });
    for (const order of (data ?? []) as { stripe_session_id: string; amount_total: number | null; currency: string | null }[]) {
      const entry = stats.get(sessionToSlug.get(order.stripe_session_id) ?? "");
      if (!entry) continue;
      entry.orders += 1;
      if (!entry.currency || entry.currency === order.currency) { entry.currency = order.currency; entry.revenue += order.amount_total ?? 0; }
    }
  }
  return stats;
}
