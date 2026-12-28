import "server-only";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { Resend } from "resend";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { getDeployment, getEnv } from "./env";
import { emailAllowed } from "./deployment-rules";
import { seal, open } from "./secret-box";
import { storefrontMediaBase } from "./storefront";
import { applyFulfillment } from "./fulfillment";
import type { Order } from "./database.types";
import { parseStorePage, starterStorePage, StorePageError } from "./store-page";
import { parseVariants, StoreInputError } from "./store-input";
import { parseBrand } from "./store-themes";
import { suggestedListing } from "./google-suggest";
import { assertStorefrontProductTarget } from "./storefronts";
import {
  MAX_MOCKUP_COLORS, MAX_PRINTFUL_VARIANTS, PRINTFUL_STATUS_LABELS, printfulSku, printfulVariantId,
  type CatalogCategory, type CatalogProductDetail, type CatalogProductSummary, type CatalogVariant,
  type DesignPlacement, type Mockup, type PrintArea,
} from "./printful-shared";
import { QUOTE_STATE, type ShipCountry } from "./shipping-countries";
import { ORDERS_EMAIL, SUPPORT_EMAIL } from "./platform-email";

// Printful print-on-demand (developers.printful.com, API v2). Each workspace connects its own Printful store
// over OAuth (PRINTFUL_CLIENT_ID / PRINTFUL_SECRET_KEY); access tokens last an hour and are refreshed with
// a rotating refresh token, both stored encrypted. Orders with printed items are created in the merchant's
// Printful store when the shopper pays and confirmed straight away (or held for approval), so Printful
// charges the merchant's own Printful billing. Shipments come back over signed webhooks; the daily cron
// retries anything that failed and catches up on missed updates.

const API = "https://api.printful.com";
const OAUTH = "https://www.printful.com/oauth";
const TOKEN_PURPOSE = "printful-oauth", WEBHOOK_PURPOSE = "printful-webhook";
const WEBHOOK_EVENTS = ["shipment_sent", "shipment_delivered", "shipment_returned", "shipment_canceled", "order_failed", "order_canceled", "order_updated", "order_put_hold", "order_remove_hold"];
/** Statuses where Printful still has work to do; the cron looks these up if webhooks went quiet. */
const OPEN = ["pending", "inreview", "inprocess", "onhold", "partial"];
const MAX_ATTEMPTS = 8;

export const printfulConfigured = () => !!process.env.PRINTFUL_CLIENT_ID?.trim() && !!process.env.PRINTFUL_SECRET_KEY?.trim();
function credentials() {
  const clientId = process.env.PRINTFUL_CLIENT_ID?.trim(), secret = process.env.PRINTFUL_SECRET_KEY?.trim();
  if (!clientId || !secret) throw new HttpError(503, "Printful isn't set up on PodStore yet. Please try again later.");
  return { clientId, secret };
}

export type PrintfulConnection = {
  store_id: string; printful_store_id: number; printful_store_name: string; access_token: string; refresh_token: string;
  expires_at: string; webhook_secret: string | null; status: "connected" | "reconnect"; hold_orders: boolean;
  last_error: string | null; connected_by: string | null; connected_at: string; updated_at: string;
  mockup_available_at?: string | null;
};
type Connection = PrintfulConnection;
export type PrintfulDesign = { product_id: string; store_id: string; catalog_product_id: number; technique: string; placements: DesignPlacement[]; created_at: string; draft_request_key?: string | null };
const connections = () => getSupabase().from("printful_connections");
const designs = () => getSupabase().from("printful_products");

async function loadConnection(storeId: string): Promise<Connection | null> {
  const { data, error } = await connections().select("*").eq("store_id", storeId).maybeSingle();
  if (error) throw new HttpError(503, "Your Printful connection couldn't be loaded. Please try again.");
  return (data as Connection | null) ?? null;
}

/** The Printful account a workspace connected, without tokens (for Connections). */
export async function printfulAccount(storeId: string) {
  const row = await loadConnection(storeId);
  return row ? { storeName: row.printful_store_name, status: row.status, lastError: row.last_error, connectedAt: row.connected_at } : null;
}

// ---------- OAuth ----------

export function printfulAuthorizeUrl(state: string, redirectUrl: string) {
  const { clientId } = credentials();
  const url = new URL(`${OAUTH}/authorize`);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("state", state);
  url.searchParams.set("redirect_url", redirectUrl);
  return url.toString();
}

type TokenResponse = { access_token?: string; refresh_token?: string; expires_at?: string | number; error?: string; error_description?: string };
async function tokenRequest(fields: Record<string, string>) {
  const { clientId, secret } = credentials();
  const response = await fetch(`${OAUTH}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ ...fields, client_id: clientId, client_secret: secret }),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const body = (await response.json().catch(() => ({}))) as TokenResponse;
  if (!response.ok || !body.access_token || !body.refresh_token) {
    const error = new Error(body.error_description || body.error || `Printful token request failed (${response.status})`) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  const seconds = Number(body.expires_at);
  // expires_at is a Unix time in seconds; fall back to Printful's stated one hour.
  const expiresAt = Number.isFinite(seconds) && seconds > 1e9 ? new Date(seconds * 1000) : new Date(Date.now() + 3600_000);
  return { access: body.access_token, refresh: body.refresh_token, expiresAt: expiresAt.toISOString() };
}

const sealToken = (value: string) => seal(value, credentials().secret, TOKEN_PURPOSE);
const openToken = (value: string) => open(value, credentials().secret, TOKEN_PURPOSE);

async function markReconnect(storeId: string, message: string) {
  await connections().update({ status: "reconnect", last_error: message.slice(0, 300), updated_at: new Date().toISOString() }).eq("store_id", storeId);
}

/** A working access token, refreshing it (and saving the rotated refresh token) when it's near expiry. */
async function accessToken(storeId: string, force = false): Promise<string> {
  const row = await loadConnection(storeId);
  if (!row) throw new HttpError(409, "Connect your Printful account first.");
  if (row.status === "reconnect") throw new HttpError(409, "Printful needs you to connect your account again.");
  if (!force && Date.parse(row.expires_at) - Date.now() > 120_000) {
    const token = openToken(row.access_token);
    if (token) return token;
  }
  const refresh = openToken(row.refresh_token);
  if (!refresh) { await markReconnect(storeId, "Your Printful connection needs renewing."); throw new HttpError(409, "Printful needs you to connect your account again."); }
  let next: Awaited<ReturnType<typeof tokenRequest>>;
  try {
    next = await tokenRequest({ grant_type: "refresh_token", refresh_token: refresh });
  } catch (error) {
    // Another request may have refreshed first (refresh tokens rotate): use its token if so.
    const latest = await loadConnection(storeId);
    if (latest && latest.refresh_token !== row.refresh_token && latest.status === "connected") {
      const token = openToken(latest.access_token);
      if (token) return token;
    }
    if ((error as { status?: number }).status && (error as { status: number }).status < 500) {
      await markReconnect(storeId, "Printful ended this connection. Connect your account again.");
      throw new HttpError(409, "Printful needs you to connect your account again.");
    }
    throw new HttpError(502, "Printful didn't respond. Please try again.");
  }
  const { data } = await connections().update({
    access_token: sealToken(next.access), refresh_token: sealToken(next.refresh), expires_at: next.expiresAt,
    status: "connected", updated_at: new Date().toISOString(),
  }).eq("store_id", storeId).eq("refresh_token", row.refresh_token).select("store_id");
  if (!(data as unknown[] | null)?.length) {
    // Lost a race: the other request's token is current.
    const latest = await loadConnection(storeId);
    const token = latest ? openToken(latest.access_token) : null;
    if (token) return token;
  }
  return next.access;
}

// ---------- API ----------

type Problem = { detail?: string; title?: string; error?: { message?: string } | string; result?: unknown; message?: string };
function problemText(body: Problem, status: number) {
  const nested = typeof body.error === "object" ? body.error?.message : body.error;
  const text = body.detail || nested || body.message || (typeof body.result === "string" ? body.result : "") || body.title;
  return (text || `Printful returned an error (${status}).`).toString().slice(0, 280);
}

function printfulError(response: Response, problem: Problem) {
  if (response.status === 429) {
    const header = response.headers.get("retry-after");
    const delay = header && /^\d+$/.test(header) ? Number(header) : Math.ceil((Date.parse(header ?? "") - Date.now()) / 1000);
    return new HttpError(429, "Printful is busy. The request can be retried.", {
      error_code: "PRINTFUL_RATE_LIMITED", retryable: true,
      retry_after_seconds: Number.isSafeInteger(delay) && delay > 0 ? delay : 60,
    });
  }
  const retryable = response.status >= 500 || response.status === 408;
  const code = retryable ? "PRINTFUL_UNAVAILABLE"
    : response.status === 401 || response.status === 403 ? "PRINTFUL_ACCESS_DENIED"
    : response.status === 404 ? "PRINTFUL_NOT_FOUND" : "PRINTFUL_REQUEST_REJECTED";
  return new HttpError(retryable ? 502 : response.status, problemText(problem, response.status), {
    error_code: code, retryable,
  });
}

const printfulUnavailable = () => new HttpError(502, "Printful didn't respond. Please try again.", {
  error_code: "PRINTFUL_UNAVAILABLE", retryable: true,
});

type PrintfulResponse<T> = Problem & { data?: T; paging?: { total?: number } };

/** One Printful API call for a workspace; retries once with a fresh token if Printful says it expired. */
async function pfResponse<T>(storeId: string, method: string, path: string, body?: unknown, retried = false): Promise<PrintfulResponse<T> | undefined> {
  const token = await accessToken(storeId, retried);
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  }).catch(() => { throw printfulUnavailable(); });
  if (response.status === 401 && !retried) return pfResponse<T>(storeId, method, path, body, true);
  if (response.status === 204) return undefined;
  const json = (await response.json().catch(() => ({}))) as PrintfulResponse<T>;
  if (!response.ok) throw printfulError(response, json);
  return json;
}

async function pf<T = unknown>(storeId: string, method: string, path: string, body?: unknown): Promise<T> {
  const json = await pfResponse<T>(storeId, method, path, body);
  return (json?.data ?? json?.result ?? json) as T;
}

/** What Printful charges to deliver these catalogue variants to a country: the standard method orders use. */
export async function printfulShippingRate(storeId: string, country: ShipCountry, items: { catalogVariantId: number; quantity: number }[]) {
  type Rate = { shipping?: string; rate?: string; currency?: string; min_delivery_days?: number; max_delivery_days?: number; shipments?: { customs_fees_possible?: boolean }[] };
  const state = QUOTE_STATE[country];
  const rates = await pf<Rate[]>(storeId, "POST", "/v2/shipping-rates", {
    recipient: { country_code: country, ...(state ? { state_code: state } : {}) },
    order_items: items.map((item) => ({ source: "catalog", catalog_variant_id: item.catalogVariantId, quantity: item.quantity })),
    currency: "USD",
  });
  const priced = (Array.isArray(rates) ? rates : []).flatMap((rate) => {
    const amount = Math.round(Number(rate.rate) * 100);
    return rate.rate && Number.isSafeInteger(amount) && amount >= 0 && (rate.currency ?? "USD") === "USD"
      ? [{ method: rate.shipping, customs: !!rate.shipments?.some((shipment) => shipment.customs_fees_possible), amount, minDays: rate.min_delivery_days ?? null, maxDays: rate.max_delivery_days ?? rate.min_delivery_days ?? null }] : [];
  });
  const chosen = priced.find((rate) => rate.method === "STANDARD") ?? priced.sort((a, b) => a.amount - b.amount)[0];
  if (!chosen) throw new HttpError(502, "Printful has no delivery method for this order.");
  return chosen;
}

// ---------- Connecting ----------

/** Finishes the OAuth return: saves the tokens, the Printful store, and subscribes to shipment webhooks. */
export async function connectPrintful(storeId: string, ownerId: string, code: string) {
  const tokens = await tokenRequest({ grant_type: "authorization_code", code }).catch(() => {
    throw new HttpError(400, "Printful didn't accept the connection. Please try again.");
  });
  const stores = await fetch(`${API}/v2/stores`, { headers: { Authorization: `Bearer ${tokens.access}` }, signal: AbortSignal.timeout(15_000), cache: "no-store" })
    .then((r) => r.json()).catch(() => ({})) as { data?: { id: number; name: string }[] };
  const store = stores.data?.[0];
  if (!store?.id) throw new HttpError(502, "Printful didn't say which store you connected. Please try again.");
  const now = new Date().toISOString();
  const { error } = await connections().upsert({
    store_id: storeId, printful_store_id: store.id, printful_store_name: (store.name ?? "").slice(0, 120),
    access_token: sealToken(tokens.access), refresh_token: sealToken(tokens.refresh), expires_at: tokens.expiresAt,
    status: "connected", last_error: null, connected_by: ownerId, connected_at: now, updated_at: now,
  }, { onConflict: "store_id" });
  if (error) throw new HttpError(503, "Your Printful connection couldn't be saved. Please try again.");
  await subscribeWebhooks(storeId).catch((e) => console.error("Printful webhooks not set up", e instanceof Error ? e.message.slice(0, 200) : ""));
}

export function printfulWebhookUrl(storeId: string) {
  return new URL(`/api/printful/webhook?store=${storeId}`, getEnv().APP_URL).toString();
}

async function subscribeWebhooks(storeId: string) {
  const url = printfulWebhookUrl(storeId);
  if (!url.startsWith("https://")) return; // Printful only calls HTTPS addresses; local development has none.
  const result = await pf<{ secret_key?: string }>(storeId, "POST", "/v2/webhooks", {
    default_url: url, events: WEBHOOK_EVENTS.map((type) => ({ type })),
  });
  if (result?.secret_key) await connections().update({ webhook_secret: seal(result.secret_key, credentials().secret, WEBHOOK_PURPOSE) }).eq("store_id", storeId);
}

export async function disconnectPrintful(storeId: string) {
  await pf(storeId, "DELETE", "/v2/webhooks").catch(() => {});
  await connections().delete().eq("store_id", storeId);
}

export async function setHoldOrders(storeId: string, hold: unknown) {
  const { error } = await connections().update({ hold_orders: hold === true, updated_at: new Date().toISOString() }).eq("store_id", storeId);
  if (error) throw new HttpError(503, "The setting couldn't be saved. Please try again.");
}

export type PrintfulOverview = {
  configured: boolean;
  connection: { storeName: string; status: "connected" | "reconnect"; holdOrders: boolean; lastError: string | null; connectedAt: string; webhooks: boolean } | null;
  orders: { id: string; createdAt: string; customer: string | null; total: number | null; currency: string | null; status: string; label: string; error: string | null; printfulId: number | null; fulfillment: string | null }[];
  products: { id: string; name: string; status: string; slug: string }[];
};

export async function printfulOverview(storeId: string): Promise<PrintfulOverview> {
  const db = getSupabase();
  const [row, orders, linked] = await Promise.all([
    loadConnection(storeId),
    db.from("orders").select("id,created_at,customer_name,amount_total,currency,printful_status,printful_error,printful_order_id,fulfillment_status")
      .eq("store_id", storeId).not("printful_status", "is", null).order("created_at", { ascending: false }).limit(50),
    designs().select("product_id").eq("store_id", storeId),
  ]);
  const ids = ((linked.data ?? []) as { product_id: string }[]).map((r) => r.product_id);
  const products = ids.length
    ? ((await db.from("products").select("id,name,status,slug").in("id", ids).is("deleted_at", null)).data ?? []) as { id: string; name: string; status: string; slug: string }[]
    : [];
  return {
    configured: printfulConfigured(),
    connection: row ? { storeName: row.printful_store_name, status: row.status, holdOrders: row.hold_orders, lastError: row.last_error, connectedAt: row.connected_at, webhooks: !!row.webhook_secret } : null,
    orders: ((orders.data ?? []) as unknown as (Order & { printful_status: string; printful_error: string | null; printful_order_id: number | null })[]).map((o) => ({
      id: o.id, createdAt: o.created_at, customer: o.customer_name ?? null, total: o.amount_total, currency: o.currency,
      status: o.printful_status, label: PRINTFUL_STATUS_LABELS[o.printful_status] ?? o.printful_status, error: o.printful_error,
      printfulId: o.printful_order_id, fulfillment: o.fulfillment_status ?? null,
    })),
    products,
  };
}

// ---------- Catalogue ----------

type RawProduct = { id: number; name: string; brand?: string | null; model?: string | null; image?: string | null; variant_count?: number; main_category_id?: number | null; description?: string; is_discontinued?: boolean; techniques?: { key: string; display_name: string; is_default?: boolean }[] };
const summary = (p: RawProduct): CatalogProductSummary => ({
  id: p.id, name: p.name, brand: p.brand ?? null, model: p.model ?? null, image: p.image ?? null, variantCount: p.variant_count ?? 0,
  categoryId: p.main_category_id ?? null,
  techniques: (p.techniques ?? []).map((t) => ({ key: t.key, name: t.display_name, isDefault: !!t.is_default })),
});

const cache = new Map<string, { at: number; value: unknown }>();
async function cached<T>(key: string, load: () => Promise<T>, ttl = 3600_000): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value as T;
  const value = await load();
  if (cache.size > 200) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** Products that ship to the US, newest catalogue first, 100 at a time. */
export async function catalogPage(storeId: string, offset: unknown, category: unknown) {
  const start = Math.max(0, Math.min(5000, Math.floor(Number(offset) || 0)));
  const cat = Number.isSafeInteger(Number(category)) && Number(category) > 0 ? Number(category) : null;
  return cached(`page:${start}:${cat}`, async () => {
    const q = new URLSearchParams({ limit: "100", offset: String(start), selling_region_name: "north_america", destination_country: "US" });
    if (cat) q.set("category_ids", String(cat));
    const raw = await pfPaged<RawProduct>(storeId, `/v2/catalog-products?${q}`);
    return { products: raw.data.filter((p) => !p.is_discontinued).map(summary), total: raw.total, next: start + 100 < raw.total ? start + 100 : null };
  });
}

async function pfPaged<T>(storeId: string, path: string) {
  const json = await pfResponse<T[]>(storeId, "GET", path);
  return { data: json?.data ?? [], total: json?.paging?.total ?? (json?.data?.length ?? 0) };
}

export async function catalogCategories(storeId: string): Promise<CatalogCategory[]> {
  return cached("categories", async () => {
    const raw = await pfPaged<{ id: number; parent_id?: number | null; title: string }>(storeId, "/v2/catalog-categories?limit=100");
    return raw.data.map((c) => ({ id: c.id, parentId: c.parent_id ?? null, title: c.title }));
  }, 6 * 3600_000);
}

const cents = (value: unknown) => {
  const n = typeof value === "number" ? value : Number.parseFloat(String(value ?? ""));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
};

async function catalogPrintAreas(storeId: string, id: number): Promise<PrintArea[]> {
  return cached(`areas:${storeId}:${id}`, async () => {
    type RawStyle = { placement: string; display_name: string; technique: string; print_area_width?: number; print_area_height?: number; dpi?: number };
    const styles = await pfPaged<RawStyle>(storeId, `/v2/catalog-products/${id}/mockup-styles?selling_region_name=north_america&limit=100`);
    const seen = new Set<string>();
    return styles.data.flatMap((s) => {
      const key = `${s.placement}:${s.technique}`;
      if (seen.has(key) || !(Number(s.print_area_width) > 0) || !(Number(s.print_area_height) > 0)) return [];
      seen.add(key);
      return [{ placement: s.placement, name: s.display_name, technique: s.technique, width: Number(s.print_area_width), height: Number(s.print_area_height), dpi: s.dpi ?? null }];
    });
  }, 1800_000);
}

/** Printful's own names for some catalogue products, e.g. "Unisex Heavy Blend Hoodie | Gildan 18500". Ones it can't give are left out. */
export async function catalogNames(storeId: string, ids: number[]): Promise<Map<number, string>> {
  const names = new Map<number, string>(), wanted = [...new Set(ids)].slice(0, 40);
  for (let start = 0; start < wanted.length; start += 5)
    await Promise.all(wanted.slice(start, start + 5).map(async (id) => {
      const name = await cached(`name:${id}`, async () => (await pf<RawProduct>(storeId, "GET", `/v2/catalog-products/${id}`)).name, 24 * 3600_000).catch(() => null);
      if (name) names.set(id, name);
    }));
  return names;
}

export async function catalogProduct(storeId: string, rawId: unknown): Promise<CatalogProductDetail> {
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(400, "Choose a Printful product.");
  // Printful includes store-specific discounts in its catalogue prices.
  return cached(`product:${storeId}:${id}`, async () => {
    const path = `/v2/catalog-products/${id}`;
    const region = "selling_region_name=north_america";
    const product = await pf<RawProduct>(storeId, "GET", `${path}?${region}`);
    const variants: CatalogVariant[] = [];
    for (let offset = 0; offset < 1000; offset += 100) {
      const page = await pfPaged<{ id: number; name: string; size?: string | null; color?: string | null; color_code?: string | null; image?: string | null }>(storeId, `${path}/catalog-variants?${region}&limit=100&offset=${offset}`);
      variants.push(...page.data.map((v) => ({ id: v.id, name: v.name, size: v.size ?? null, color: v.color ?? null, colorCode: v.color_code ?? null, image: v.image ?? null })));
      if (offset + 100 >= page.total) break;
    }
    type RawPrices = { currency?: string; product?: { placements?: { id: string; price?: string | number; technique_key?: string }[] }; variants?: { id: number; techniques?: { technique_key: string; price?: string | number; discounted_price?: string | number }[] }[] };
    const prices: CatalogProductDetail["prices"] = {};
    const placementPrices: Record<string, number> = {};
    let currency = "usd";
    for (let offset = 0; offset < 1000;) {
      const page = await pfResponse<RawPrices>(storeId, "GET", `${path}/prices?${region}&currency=USD&limit=100&offset=${offset}`);
      const raw = page?.data;
      if (!page || !raw || !Array.isArray(raw.variants)) throw new HttpError(502, "Printful didn't return catalogue prices. Please try again.");
      if (offset === 0) {
        currency = (raw.currency ?? "USD").toLowerCase();
        for (const placement of raw.product?.placements ?? []) {
          const amount = cents(placement.price);
          if (amount !== null) placementPrices[placement.id] = amount;
        }
      }
      for (const variant of raw.variants) {
        prices[variant.id] = {};
        for (const technique of variant.techniques ?? []) {
          const amount = cents(technique.discounted_price ?? technique.price);
          if (amount !== null) prices[variant.id][technique.technique_key] = amount;
        }
      }
      offset += raw.variants.length;
      if (offset >= (page.paging?.total ?? offset)) break;
      if (!raw.variants.length) throw new HttpError(502, "Printful returned incomplete catalogue prices. Please try again.");
    }
    const areas = await catalogPrintAreas(storeId, id);
    return { product: { ...summary(product), description: (product.description ?? "").slice(0, 4000) }, variants, prices, placementPrices, currency, areas };
  }, 1800_000);
}

// ---------- Artwork and mockups ----------

const ARTWORK = /^([0-9a-f-]{36})\/printful\/[0-9a-f-]{36}\.(png|jpg)$/;

/** A one-time upload address for print artwork (PNG or JPG up to 25 MB) in the public storefront bucket. */
export async function artworkUpload(storeId: string, type: unknown) {
  const extension = type === "image/png" ? "png" : type === "image/jpeg" ? "jpg" : null;
  if (!extension) throw new HttpError(400, "Print files must be PNG (best, with a transparent background) or JPG.");
  const path = `${storeId}/printful/${randomUUID()}.${extension}`;
  const { data, error } = await getSupabase().storage.from("storefront").createSignedUploadUrl(path);
  if (error || !data) throw new HttpError(503, "The upload couldn't start. Please try again.");
  return { path, signedUrl: data.signedUrl, contentType: type as string, url: storefrontMediaBase() + path };
}

function artworkUrl(storeId: string, url: unknown) {
  const base = storefrontMediaBase();
  if (typeof url !== "string" || !url.startsWith(base)) throw new HttpError(400, "Upload your artwork again.");
  const path = url.slice(base.length);
  const match = ARTWORK.exec(path);
  if (!match || match[1] !== storeId) throw new HttpError(400, "Upload your artwork again.");
  return url;
}

function checkPlacements(storeId: string, raw: unknown): DesignPlacement[] {
  if (!Array.isArray(raw) || !raw.length || raw.length > 6) throw new HttpError(400, "Add your artwork to at least one print area.");
  const seen = new Set<string>();
  return raw.map((entry) => {
    const p = (entry ?? {}) as Record<string, unknown>;
    const placement = typeof p.placement === "string" && /^[a-z0-9_]{1,40}$/.test(p.placement) ? p.placement : null;
    if (!placement || seen.has(placement)) throw new HttpError(400, "Choose each print area once.");
    seen.add(placement);
    const pos = (p.position ?? {}) as Record<string, unknown>;
    const n = (v: unknown) => { const x = Number(v); if (!Number.isFinite(x) || x < 0 || x > 200) throw new HttpError(400, "The artwork's position is invalid."); return Math.round(x * 1000) / 1000; };
    const position = { width: n(pos.width), height: n(pos.height), top: n(pos.top), left: n(pos.left) };
    if (!position.width || !position.height) throw new HttpError(400, "The artwork's position is invalid.");
    return { placement, url: artworkUrl(storeId, p.url), position };
  });
}

const technique = (value: unknown) => {
  if (typeof value !== "string" || !/^[a-z0-9_-]{1,40}$/.test(value)) throw new HttpError(400, "Choose a print technique.");
  return value;
};
const layerPlacements = (tech: string, placements: DesignPlacement[]) =>
  placements.map((p) => ({ placement: p.placement, technique: tech, layers: [{ type: "file", url: p.url, position: p.position }] }));

/** Starts Printful's mockup generator for one variant of each chosen colour. */
export async function startMockups(storeId: string, body: Record<string, unknown>) {
  const productId = Number(body.catalogProductId);
  if (!Number.isSafeInteger(productId) || productId <= 0) throw new HttpError(400, "Choose a Printful product.");
  const variantIds = Array.isArray(body.variantIds) ? [...new Set(body.variantIds.map(Number).filter((v) => Number.isSafeInteger(v) && v > 0))].slice(0, MAX_MOCKUP_COLORS) : [];
  if (!variantIds.length) throw new HttpError(400, "Choose at least one colour.");
  const tech = technique(body.technique);
  const placements = checkPlacements(storeId, body.placements);
  const areas = await catalogPrintAreas(storeId, productId);
  for (const { placement, position } of placements) {
    const area = areas.find((candidate) => candidate.placement === placement && candidate.technique === tech);
    if (!area) throw new HttpError(400, `Printful does not list a ${placement} print area for ${tech}. Choose a placement from the catalogue product.`, {
      error_code: "PRINTFUL_INVALID_PLACEMENT",
    });
    if (position.left + position.width > area.width + 0.001 || position.top + position.height > area.height + 0.001) {
      throw new HttpError(400, `Artwork for ${placement} must fit within ${area.width} × ${area.height} inches, including left and top offsets.`, {
        error_code: "PRINTFUL_INVALID_PLACEMENT",
      });
    }
  }
  const tasks = await pf<{ id: number }[]>(storeId, "POST", "/v2/mockup-tasks", {
    format: "jpg", mockup_width_px: 1000,
    products: [{ source: "catalog", catalog_product_id: productId, catalog_variant_ids: variantIds, placements: layerPlacements(tech, placements) }],
  });
  const id = Array.isArray(tasks) ? tasks[0]?.id : (tasks as unknown as { id?: number })?.id;
  if (!id) throw new HttpError(502, "Printful didn't start the mockups. Please try again.");
  return { taskId: id };
}

export async function mockupResult(storeId: string, rawId: unknown): Promise<{ status: string; mockups: Mockup[]; problem: string | null }> {
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(400, "Unknown mockup task.");
  type Task = { status: string; catalog_variant_mockups?: { catalog_variant_id: number; mockups?: { placement: string; mockup_url: string }[] }[]; failure_reasons?: { detail?: string }[] };
  const tasks = await pf<Task[]>(storeId, "GET", `/v2/mockup-tasks?id=${id}`);
  const task = Array.isArray(tasks) ? tasks[0] : (tasks as unknown as Task);
  if (!task) return { status: "pending", mockups: [], problem: null };
  const mockups = (task.catalog_variant_mockups ?? []).flatMap((v) => (v.mockups ?? []).filter((m) => m.mockup_url?.startsWith("https://")).map((m) => ({ variantId: v.catalog_variant_id, placement: m.placement, url: m.mockup_url })));
  return { status: task.status, mockups, problem: task.failure_reasons?.[0]?.detail?.slice(0, 280) ?? null };
}

// ---------- Making a PodStore product ----------

async function fetchImage(url: string) {
  const host = new URL(url).hostname;
  if (!/(^|\.)printful\.com$|(^|\.)printful\.(?:net|io)$|amazonaws\.com$|cloudfront\.net$/.test(host)) throw new HttpError(400, "That mockup didn't come from Printful.");
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
  if (!response.ok) throw new HttpError(502, "A mockup couldn't be downloaded from Printful. Make the mockups again.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > 10 * 1024 * 1024) throw new HttpError(400, "A mockup was too large.");
  return bytes;
}

/**
 * Creates a draft PodStore product from a Printful design: the chosen variants with their prices, mockups as
 * the gallery (each colour's photo shows when that colour is picked), and the print design kept for orders.
 */
export async function createPrintfulProduct(storeId: string, body: Record<string, unknown>) {
  const db = getSupabase();
  const clean = (value: string) => value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  const name = typeof body.name === "string" ? clean(body.name).slice(0, 120).trim() : "";
  if (!name) throw new HttpError(400, "Give the product a name.");
  const tagline = typeof body.tagline === "string" ? clean(body.tagline).slice(0, 200) : "";
  const slug = (typeof body.slug === "string" && body.slug ? body.slug : name).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").slice(0, 50).replace(/^-+|-+$/g, "") || "product";
  const tech = technique(body.technique);
  const placements = checkPlacements(storeId, body.placements);
  const priced = Array.isArray(body.variants) ? body.variants : [];
  if (!priced.length) throw new HttpError(400, "Choose at least one colour and size.");
  if (priced.length > MAX_PRINTFUL_VARIANTS) throw new HttpError(400, `A product can have at most ${MAX_PRINTFUL_VARIANTS} colour and size combinations.`);
  const variantPrices = priced.map((entry) => {
    const value = (entry ?? {}) as Record<string, unknown>;
    return { id: Number(value.id), price: Math.round(Number(value.price)) };
  });
  const requestKey = createHash("sha256").update(JSON.stringify([
    name, tagline, slug, body.storefrontId ?? null, Number(body.catalogProductId), tech, placements,
    [...variantPrices].sort((a, b) => a.id - b.id),
  ])).digest("hex");
  const request = () => designs().select("product_id").eq("store_id", storeId).eq("draft_request_key", requestKey).maybeSingle();
  const existing = await request();
  if (existing.error) throw new HttpError(503, "Could not check for an existing Printful draft. Try again.");
  if (existing.data) return { productId: existing.data.product_id };
  const storefrontId = await assertStorefrontProductTarget(storeId, body.storefrontId);
  const detail = await catalogProduct(storeId, body.catalogProductId);
  const known = new Map(detail.variants.map((v) => [v.id, v]));
  const chosen = variantPrices.map(({ id, price }) => {
    const variant = known.get(id);
    if (!variant) throw new HttpError(400, "One of the chosen sizes is no longer available. Reload and try again.");
    if (!Number.isInteger(price) || price < 50 || price > 99_999_999) throw new HttpError(400, `Set a price of at least 0.50 for ${variant.name}.`);
    const extra = placements.slice(1).reduce((sum, p) => sum + (detail.placementPrices[p.placement] ?? 0), 0);
    const base = detail.prices[variant.id]?.[tech];
    const cost = base === undefined ? null : base + extra;
    return { variant, price, cost };
  });
  const mockups = (Array.isArray(body.mockups) ? body.mockups : []).slice(0, 12).flatMap((m) => {
    const x = (m ?? {}) as Record<string, unknown>;
    return typeof x.url === "string" && x.url.startsWith("https://") && Number.isSafeInteger(Number(x.variantId)) ? [{ url: x.url, variantId: Number(x.variantId) }] : [];
  });
  if (!mockups.length) throw new HttpError(400, "Make the mockups first, so the product has photos.");
  const productId = randomUUID();
  const { data: profiles, error: profileError } = await db.from("shipping_profiles").select("id")
    .eq("store_id", storeId).order("created_at").limit(1);
  if (profileError) throw new HttpError(503, "Could not load shipping profiles. Try again.");
  const { saveStoreMediaBytes } = await import("./manage-stores");
  const gallery: { path: string; color: string | null }[] = [];
  const discardMedia = async () => {
    if (gallery.length) await db.storage.from("storefront").remove(gallery.map(({ path }) => path));
  };
  let committing = false;
  try {
    const colorOf = (id: number) => known.get(id)?.color ?? null;
    for (const m of mockups) {
      const saved = await saveStoreMediaBytes(productId, await fetchImage(m.url), storeId);
      gallery.push({ path: saved.path, color: colorOf(m.variantId) });
    }
    const photoFor = (color: string | null) => gallery.find((g) => g.color === color)?.path ?? gallery[0].path;
    const hasColor = chosen.some((c) => c.variant.color), hasSize = chosen.some((c) => c.variant.size);
    const variants = chosen.map((c, index) => {
      const options: Record<string, string> = {};
      if (hasColor) options.Color = c.variant.color ?? "Default";
      if (hasSize) options.Size = c.variant.size ?? "One size";
      if (!hasColor && !hasSize) options.Style = c.variant.name.slice(0, 60);
      return {
        id: randomUUID(), options, sku: null, price_amount: c.price, compare_at_amount: null,
        image_path: photoFor(c.variant.color), active: true, supplier_url: null, supplier_sku: printfulSku(c.variant.id),
        stock: null, stock_seen: null, position: index,
      };
    });
    const page = starterStorePage();
    page.sections = page.sections.filter((section) => section.type !== "announcement");
    const description = clean(detail.product.description).replace(/<[^>]*>/g, "").trim();
    for (const section of page.sections) {
      if (section.type === "features" && description) {
        section.data.items = (description.match(/.{1,600}(?:\s|$)|.{1,600}/g) ?? []).slice(0, 8)
          .map((part, index) => ({ eyebrow: "", title: index === 0 ? "Product details" : "More details", text: part.trim(), media: null }))
          .filter((item) => item.text);
      }
      if (section.type !== "hero") continue;
      section.data.headline = name;
      section.data.subheadline = tagline;
      section.data.media = gallery.map((g) => ({ path: g.path, kind: "image" as const, alt: `${name}${g.color ? `, ${g.color}` : ""}`.slice(0, 160), poster: null, ...(g.color && hasColor ? { forOption: { name: "Color", value: g.color } } : {}) }));
      section.data.badges = ["Printed to order", "Secure checkout"];
    }
    const specs = page.sections.find((s) => s.type === "specs");
    const model = clean([detail.product.brand, detail.product.model].filter(Boolean).join(" ") || detail.product.name);
    if (specs?.type === "specs" && model) {
      specs.enabled = true;
      specs.data.rows = [{ label: "Product", value: model.slice(0, 300) }];
    }
    // What Printful says about the blank (unisex, adult sizes) goes to Google with it; the merchant can change it in Search.
    const google = suggestedListing({ name, tagline, supplier: [detail.product.name], variants }, page);
    if (google) page.google = google;
    const product = {
      status: "draft", name, slug, tagline, description, theme: "clean-minimal",
      brand: parseBrand({ name: name.slice(0, 40).trim() }, storeId, productId),
      page: parseStorePage(page, storeId, productId), policies: {}, shipping_profile_id: profiles?.[0]?.id ?? null,
    };
    const validated = parseVariants(variants, storeId, productId).map((variant, i) => ({ ...variant, unit_cost: chosen[i].cost }));
    committing = true;
    const saved = await db.rpc("create_printful_draft", {
      p_store_id: storeId, p_product_id: productId, p_storefront_id: storefrontId, p_request_key: requestKey,
      p_product: product, p_variants: validated, p_design: { catalog_product_id: detail.product.id, technique: tech, placements },
    });
    if (saved.error || !saved.data) {
      if (saved.error?.code === "PT409") throw new HttpError(409, "Save an active storefront draft before adding products.");
      throw new HttpError(503, "Could not save the Printful draft. Retry the same request.");
    }
    if (saved.data !== productId) await discardMedia().catch(() => {});
    return { productId: saved.data };
  } catch (error) {
    // A lost RPC response may follow a successful commit. Check before removing its media.
    if (committing) {
      const saved = await request();
      if (!saved.error && saved.data?.product_id !== productId) await discardMedia().catch(() => {});
      if (saved.data) return { productId: saved.data.product_id };
    } else {
      await discardMedia().catch(() => {});
    }
    if (error instanceof StoreInputError || error instanceof StorePageError) throw new HttpError(400, error.message);
    throw error;
  }
}

// ---------- Orders ----------

type PfOrder = { id: number; external_id?: string | null; status: string; costs?: { calculation_status?: string; total?: string | number | null } };
const externalId = (orderId: string) => orderId.replace(/-/g, "");
const orderIdFromExternal = (external: string | null | undefined) =>
  external && /^[0-9a-f]{32}$/.test(external) ? `${external.slice(0, 8)}-${external.slice(8, 12)}-${external.slice(12, 16)}-${external.slice(16, 20)}-${external.slice(20)}` : null;

type PrintfulOrderRow = Order & { printful_order_id: number | null; printful_status: string | null; printful_error: string | null; printful_attempts: number; printful_alerted_at: string | null };

async function setOrder(order: PrintfulOrderRow, changes: Partial<PrintfulOrderRow>) {
  const { data } = await getSupabase().from("orders").update(changes).eq("id", order.id).eq("store_id", order.store_id).select("*").maybeSingle();
  return (data as PrintfulOrderRow | null) ?? { ...order, ...changes };
}

/** The order's printed items, as Printful order items; empty when it has none. */
async function printfulItems(order: Order) {
  const items = order.physical_snapshot?.items ?? [];
  const printed = items.flatMap((item) => { const id = printfulVariantId(item.supplierSku); return id ? [{ item, id }] : []; });
  if (!printed.length) return { lines: [], all: false };
  const ids = [...new Set(printed.map((p) => p.item.productId))];
  const { data } = await designs().select("*").eq("store_id", order.store_id).in("product_id", ids);
  const byProduct = new Map(((data ?? []) as { product_id: string; technique: string; placements: DesignPlacement[] }[]).map((d) => [d.product_id, d]));
  const lines = printed.flatMap(({ item, id }) => {
    const design = byProduct.get(item.productId);
    if (!design) return [];
    return [{
      source: "catalog", catalog_variant_id: id, external_id: item.variantId.replace(/-/g, "").slice(0, 32), quantity: item.quantity,
      name: `${item.name}${item.variantLabel ? ` (${item.variantLabel})` : ""}`.slice(0, 200), retail_price: (item.unitAmount / 100).toFixed(2),
      placements: layerPlacements(design.technique, design.placements),
    }];
  });
  return { lines, all: lines.length > 0 && lines.length === items.length };
}

async function findPrintfulOrder(storeId: string, order: Order) {
  try { return await pf<PfOrder>(storeId, "GET", `/v2/orders/@${externalId(order.id)}`); }
  catch (error) { if (error instanceof HttpError && (error.status === 400 || error.status === 404)) return null; throw error; }
}

/**
 * Sends an order's printed items to the merchant's Printful store: creates the order (once, keyed by our
 * order id), then confirms it unless the owner holds orders for review. Safe to call again at any time.
 */
export async function submitPrintfulOrder(orderId: string, storeId: string, opts: { approve?: boolean } = {}) {
  const db = getSupabase();
  const { data } = await db.from("orders").select("*").eq("id", orderId).eq("store_id", storeId).maybeSingle();
  let order = data as PrintfulOrderRow | null;
  if (!order || order.kind !== "physical" || order.cancelled_at) return null;
  const connection = await loadConnection(storeId);
  if (!connection) return null;
  const { lines, all } = await printfulItems(order);
  if (!lines.length) return null;
  if (["fulfilled", "canceled", "inprocess", "partial"].includes(order.printful_status ?? "")) return order;
  try {
    if (connection.status === "reconnect") throw new HttpError(409, "Connect your Printful account again, then retry this order.");
    let pfOrder: PfOrder | null = order.printful_order_id ? await pf<PfOrder>(storeId, "GET", `/v2/orders/${order.printful_order_id}`) : await findPrintfulOrder(storeId, order);
    if (!pfOrder) {
      const a = order.shipping_address;
      if (!a?.line1 || !a.city || !a.country || !a.postal_code) throw new HttpError(400, "The order has no complete shipping address.");
      order = await setOrder(order, { printful_status: "queued", printful_attempts: order.printful_attempts + 1 });
      pfOrder = await pf<PfOrder>(storeId, "POST", "/v2/orders", {
        external_id: externalId(order.id),
        shipping: "STANDARD",
        recipient: {
          name: (a.name ?? order.customer_name ?? "Customer").slice(0, 100), address1: a.line1, address2: a.line2 ?? undefined, city: a.city,
          state_code: a.state ?? undefined, country_code: a.country, zip: a.postal_code, phone: a.phone ?? undefined, email: order.email,
        },
        order_items: lines,
      });
    }
    order = await setOrder(order, { printful_order_id: pfOrder.id, printful_status: pfOrder.status, printful_error: null });
    const hold = connection.hold_orders && !opts.approve;
    if (["draft", "failed"].includes(pfOrder.status) && !hold) {
      // Printful works out the costs first; confirming before then is refused, so wait a few seconds.
      for (let i = 0; i < 6 && pfOrder.costs?.calculation_status !== "done"; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        pfOrder = await pf<PfOrder>(storeId, "GET", `/v2/orders/${pfOrder.id}`);
      }
      if (pfOrder.costs?.calculation_status === "done") {
        pfOrder = await pf<PfOrder>(storeId, "POST", `/v2/orders/${pfOrder.id}/confirmation`);
        const confirmed = ["draft", "failed"].includes(pfOrder.status) ? "pending" : pfOrder.status;
        order = await setOrder(order, { printful_status: confirmed, printful_error: null });
        if (all && (order.fulfillment_status ?? "needs_ordering") === "needs_ordering") {
          await applyFulfillment(order.id, "needs_ordering", { action: "ordered", supplierRef: `Printful #${pfOrder.id}`, supplierCost: cents(pfOrder.costs?.total) }, storeId).catch(() => {});
        }
      }
    }
    return order;
  } catch (error) {
    const message = error instanceof HttpError ? error.message : "Printful couldn't be reached.";
    order = await setOrder(order, { printful_status: order.printful_order_id ? order.printful_status ?? "error" : "error", printful_error: message.slice(0, 300) });
    await alertOwner(order, message).catch(() => {});
    if (opts.approve) throw error instanceof HttpError ? error : new HttpError(502, message);
    return order;
  }
}

/** One email per order when Printful can't take it, so the owner can fix it (address, billing, connection). */
async function alertOwner(order: PrintfulOrderRow, message: string) {
  if (order.printful_alerted_at) return;
  const db = getSupabase();
  const { data: store } = await db.from("stores").select("name,owner_user_id").eq("id", order.store_id).maybeSingle();
  const email = store?.owner_user_id ? (await db.auth.admin.getUserById(store.owner_user_id)).data.user?.email : null;
  const deployment = getDeployment(), env = getEnv();
  if (!email || (!deployment.production && !emailAllowed(email, deployment.emailAllowlist))) return;
  const claimed = await db.from("orders").update({ printful_alerted_at: new Date().toISOString() }).eq("id", order.id).is("printful_alerted_at", null).select("id");
  if (!(claimed.data as unknown[] | null)?.length) return;
  const link = new URL("/admin/printful", env.APP_URL).toString();
  const subject = `${deployment.production ? "" : "[Preview] "}An order couldn't be sent to Printful`;
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  await new Resend(env.RESEND_API_KEY).emails.send({
    from: `PodStore <${ORDERS_EMAIL}>`, replyTo: SUPPORT_EMAIL, to: email, subject,
    text: `An order in ${store?.name ?? "your store"} (${order.customer_name ?? order.email}) couldn't be sent to Printful.\n\nPrintful said: ${message}\n\nFix it and press Retry: ${link}\n\nPodStore retries automatically once a day.`,
    html: `<p>An order in <strong>${esc(store?.name ?? "your store")}</strong> (${esc(order.customer_name ?? order.email)}) couldn't be sent to Printful.</p><p>Printful said: <em>${esc(message)}</em></p><p><a href="${link}">Fix it and press Retry</a>. PodStore also retries automatically once a day.</p>`,
  }, { idempotencyKey: `printful-alert-${order.id}`, signal: AbortSignal.timeout(15_000) });
}

/** After payment: send the order to Printful if it has printed items. Never throws, so checkout always completes. */
export async function queuePrintfulOrder(order: Pick<Order, "id" | "store_id" | "kind">) {
  if (order.kind !== "physical") return;
  try {
    const { appInstalled } = await import("./workspace-apps");
    if (!(await appInstalled(order.store_id, "printful" as never))) return;
    await submitPrintfulOrder(order.id, order.store_id);
  } catch (error) {
    console.error("Printful order not sent", error instanceof Error ? error.message.slice(0, 200) : "");
  }
}

type Shipment = { carrier?: string | null; service?: string | null; tracking_number?: string | null; tracking_url?: string | null; shipment_status?: string | null; delivery_status?: string | null; delivered_at?: string | null; shipped_at?: string | null };

/** Brings an order up to date with Printful: status, failures, and tracking once it ships. */
export async function syncPrintfulOrder(orderId: string, storeId: string) {
  const { data } = await getSupabase().from("orders").select("*").eq("id", orderId).eq("store_id", storeId).maybeSingle();
  let order = data as PrintfulOrderRow | null;
  if (!order?.printful_order_id) return order;
  const pfOrder = await pf<PfOrder & { status: string }>(storeId, "GET", `/v2/orders/${order.printful_order_id}`);
  order = await setOrder(order, { printful_status: pfOrder.status, ...(pfOrder.status === "failed" ? { printful_error: "Printful couldn't process this order. Open it in Printful to see why, fix it, then press Retry." } : {}) });
  if (pfOrder.status === "draft" && !(await loadConnection(storeId))?.hold_orders) return submitPrintfulOrder(order.id, storeId);
  const { all } = await printfulItems(order);
  if (!all) return order;
  const shipments = await pf<Shipment[]>(storeId, "GET", `/v2/orders/${order.printful_order_id}/shipments`).catch(() => [] as Shipment[]);
  const sent = (Array.isArray(shipments) ? shipments : []).filter((s) => s.tracking_number && !/cancel/i.test(s.shipment_status ?? ""));
  const latest = sent[sent.length - 1];
  const status = order.fulfillment_status ?? "needs_ordering";
  if (latest && ["needs_ordering", "ordered"].includes(status)) {
    const tracking = String(latest.tracking_number).replace(/[^A-Za-z0-9-]/g, "").slice(0, 100);
    const url = latest.tracking_url?.startsWith("https://") ? latest.tracking_url : "";
    if (tracking.length >= 4) order = (await applyFulfillment(order.id, status, { action: "shipped", carrier: (latest.carrier ?? "").slice(0, 60), trackingNumber: tracking, trackingUrl: url, notify: true }, storeId).catch(() => order)) as PrintfulOrderRow;
  }
  if ((order.fulfillment_status === "shipped") && sent.length && sent.every((s) => s.delivered_at || /delivered/i.test(s.delivery_status ?? ""))) {
    order = (await applyFulfillment(order.id, "shipped", { action: "delivered" }, storeId).catch(() => order)) as PrintfulOrderRow;
  }
  return order;
}

/** A Printful webhook: checks the signature, then looks the order up in Printful rather than trusting the payload. */
export async function handlePrintfulWebhook(storeId: string, raw: string, signature: string | null) {
  const connection = await loadConnection(storeId);
  if (!connection?.webhook_secret || !signature) return false;
  const secretHex = open(connection.webhook_secret, credentials().secret, WEBHOOK_PURPOSE);
  if (!secretHex) return false;
  const key = /^[0-9a-f]+$/i.test(secretHex) && secretHex.length % 2 === 0 ? Buffer.from(secretHex, "hex") : Buffer.from(secretHex);
  const expected = createHmac("sha256", key).update(raw).digest("hex");
  const given = signature.trim().toLowerCase();
  if (given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return false;
  let event: { type?: string; data?: { order?: { id?: number; external_id?: string } } };
  try { event = JSON.parse(raw); } catch { return true; }
  const ourId = orderIdFromExternal(event.data?.order?.external_id);
  if (ourId) await syncPrintfulOrder(ourId, storeId).catch((e) => console.error("Printful webhook sync failed", e instanceof Error ? e.message.slice(0, 200) : ""));
  return true;
}

/** Daily: retry orders that didn't reach Printful, confirm released holds, and catch up on quiet open orders. */
export async function syncPrintfulOrders(limit = 40, budgetMs = 20_000) {
  const started = Date.now();
  const db = getSupabase();
  const { data: stores } = await connections().select("store_id").eq("status", "connected");
  const ids = ((stores ?? []) as { store_id: string }[]).map((s) => s.store_id);
  if (!ids.length) return { retried: 0, synced: 0 };
  const since = new Date(Date.now() - 30 * 86400_000).toISOString();
  const { data } = await db.from("orders").select("id,store_id,printful_status,printful_attempts,printful_order_id")
    .in("store_id", ids).eq("kind", "physical").gte("created_at", since)
    .in("printful_status", ["error", "queued", ...OPEN]).limit(limit);
  let retried = 0, synced = 0;
  for (const o of (data ?? []) as unknown as PrintfulOrderRow[]) {
    if (Date.now() - started > budgetMs) break;
    try {
      if (!o.printful_order_id && o.printful_attempts < MAX_ATTEMPTS) { await submitPrintfulOrder(o.id, o.store_id); retried++; }
      else if (o.printful_order_id) { await syncPrintfulOrder(o.id, o.store_id); synced++; }
    } catch { /* the next run tries again */ }
  }
  return { retried, synced };
}
