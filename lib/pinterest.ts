import "server-only";
import { createHash } from "node:crypto";
import { cache } from "react";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { getDeployment, getEnv } from "./env";
import { seal, open } from "./secret-box";
import { optedOut, sha256, e164 } from "./tiktok";
import { shopperApps } from "./workspace-apps";
import { listStorefronts } from "./storefronts";
import { publicSiteUrl } from "./site-domains";
import { siteProducts } from "./site-products";
import type { Order } from "./database.types";
import type { AdAttribution, Checkout } from "./catalog.types";
import {
  AD_ACCOUNT_ID, AUDIENCE_TYPES, CATEGORY_GENDERS, CATEGORY_REGIONS, CATEGORY_VERTICALS, ENGAGEMENT_TYPES, LOOKBACK_WINDOWS,
  PIN_ALT_MAX, PIN_DESCRIPTION_MAX, PIN_STYLES, PIN_TITLE_MAX, TAG_ID, TREND_AGES, TREND_GENDERS, TREND_INTERESTS, TREND_REGIONS,
  TREND_TYPES, VERIFY_CODE, humanize, verifyCodeFrom,
  type AudienceInsight, type AudienceValue, type CategoryDetail, type CategoryTrend, type Demographics, type FeaturedTopic,
  type KeywordTrend, type TrendResult,
} from "./pinterest-shared";
import { singleProductStores } from "./single-product-stores";
import { sameWebsite } from "./google-merchant-shared";

// Pinterest (developers.pinterest.com, API v5), an installable app.
//
// - Each workspace connects its own Pinterest account over OAuth (PINTEREST_APP_ID / PINTEREST_APP_SECRET).
//   Access tokens last 30 days; refresh tokens 60 days and rotate. Both are stored encrypted.
// - Product research (Trends, audience insights) runs with the merchant's own token, so each merchant uses
//   their own rate limit and Pinterest data goes only to the account that asked for it. Nothing read from
//   the API is stored: Pinterest's developer guidelines say "call the API each time".
// - Pins are written in PodStore and published only after the merchant approves each one and its time
//   (developer guidelines: "the end user must choose each Pin to be published").
// - Conversions: the Pinterest tag runs in the shopper's browser (components/storefront/pinterest.tsx) and
//   paid orders are also sent from the server with the same event id, using the merchant's own Conversions
//   token. Shoppers who opt out (Global Privacy Control or "Your privacy choices") are tracked by neither.

const API = "https://api.pinterest.com/v5";
const AUTHORIZE = "https://www.pinterest.com/oauth/";
const TOKEN_PURPOSE = "pinterest-oauth", CONVERSION_PURPOSE = "pinterest-conversions";
/** Only what the built features use. No ads:write, catalogs:write or secret boards. */
export const PINTEREST_SCOPES = ["user_accounts:read", "boards:read", "boards:write", "pins:read", "pins:write", "catalogs:read", "ads:read"] as const;
const SCOPE_USES: Record<string, string> = {
  "user_accounts:read": "Trends, account details and claimed websites",
  "boards:read": "Choosing a board for your Pins", "boards:write": "Creating a board from PodStore",
  "pins:read": "Pin performance", "pins:write": "Publishing the Pins you approve",
  "catalogs:read": "Checking your catalogue feed in Pinterest", "ads:read": "Audience insights from your ad account",
};
const MAX_PIN_ATTEMPTS = 5, MAX_EVENT_ATTEMPTS = 5;

export const pinterestConfigured = () => !!process.env.PINTEREST_APP_ID?.trim() && !!process.env.PINTEREST_APP_SECRET?.trim();
function credentials() {
  const appId = process.env.PINTEREST_APP_ID?.trim(), secret = process.env.PINTEREST_APP_SECRET?.trim();
  if (!appId || !secret) throw new HttpError(503, "Pinterest isn't set up on PodStore yet. Please try again later.");
  return { appId, secret };
}
/** The address Pinterest returns to; it must match one registered on the Pinterest app exactly. */
export function pinterestRedirectUri() {
  return process.env.PINTEREST_REDIRECT_URI?.trim() || new URL("/api/admin/pinterest/callback", getEnv().APP_URL).toString();
}
/** Trial apps' Pins are visible only to their creator; Standard access (after Pinterest's review) lifts that. */
export const pinterestAccessTier = () => (process.env.PINTEREST_ACCESS_TIER?.trim().toLowerCase() === "standard" ? "standard" : "trial");

const sealToken = (value: string) => seal(value, credentials().secret, TOKEN_PURPOSE);
const openToken = (value: string) => open(value, credentials().secret, TOKEN_PURPOSE);
const sealConversion = (value: string) => seal(value, credentials().secret, CONVERSION_PURPOSE);
const openConversion = (value: string) => open(value, credentials().secret, CONVERSION_PURPOSE);

export type PinterestConnection = {
  store_id: string; pinterest_user_id: string; username: string; account_type: string; scopes: string[];
  access_token: string; refresh_token: string; access_expires_at: string; refresh_expires_at: string | null;
  status: "connected" | "reconnect"; daily_pin_limit: number; last_error: string | null; connected_by: string | null;
  connected_at: string; updated_at: string;
};
export type PinterestStorefrontRow = {
  storefront_id: string; store_id: string; verify_code: string | null; save_button: boolean; tag_id: string | null;
  ad_account_id: string | null; conversion_token: string | null; updated_at: string;
  /** The address Pinterest last said is claimed, and when (Channels). */
  website: string | null; claimed_at: string | null;
};
export type PinterestPinRow = {
  id: string; store_id: string; storefront_id: string | null; product_id: string | null; image_url: string; title: string;
  description: string; alt_text: string; link: string; board_id: string | null; board_name: string | null; campaign: string | null;
  status: "draft" | "scheduled" | "publishing" | "published" | "failed" | "cancelled"; scheduled_at: string | null;
  approved_at: string | null; approved_by: string | null; pin_id: string | null; content_key: string; attempts: number;
  last_error: string | null; created_by: string | null; created_at: string; updated_at: string; published_at: string | null;
};
export type PinterestEventRow = {
  id: number; store_id: string; storefront_id: string; order_id: string | null; checkout_id: string | null; event_name: "checkout";
  event_id: string; value_minor: number | null; currency: string | null; status: "pending" | "sent" | "failed" | "skipped";
  test: boolean; click_id: boolean; attempts: number; http_status: number | null; message: string | null; created_at: string; sent_at: string | null;
};
const connections = () => getSupabase().from("pinterest_connections");
const storefrontSettings = () => getSupabase().from("pinterest_storefronts");
const pins = () => getSupabase().from("pinterest_pins");
const events = () => getSupabase().from("pinterest_events");

/** The Pinterest account a workspace connected, without tokens (for Connections). */
export async function pinterestAccount(storeId: string) {
  const row = await loadConnection(storeId);
  return row ? { username: row.username, accountType: row.account_type, status: row.status, lastError: row.last_error, connectedAt: row.connected_at } : null;
}

/** Each storefront's website claim and Pinterest tag, and whether purchases also go to Pinterest from the server (for Channels). */
export async function pinterestTracking(storeId: string) {
  const { data } = await storefrontSettings().select("storefront_id,verify_code,website,claimed_at,tag_id,ad_account_id,conversion_token").eq("store_id", storeId);
  return new Map(((data ?? []) as PinterestStorefrontRow[])
    .map((r) => [r.storefront_id, { tagId: r.tag_id, server: !!(r.tag_id && r.ad_account_id && r.conversion_token), verifyCode: r.verify_code, claimedAt: r.claimed_at ? r.website : null }]));
}

/** Whether the workspace's Pinterest account is connected and working (for pages outside the app). */
export async function pinterestConnected(storeId: string) {
  return (await loadConnection(storeId).catch(() => null))?.status === "connected";
}

async function loadConnection(storeId: string): Promise<PinterestConnection | null> {
  const { data, error } = await connections().select("*").eq("store_id", storeId).maybeSingle();
  if (error) throw new HttpError(503, "Your Pinterest connection couldn't be loaded. Please try again.");
  return (data as PinterestConnection | null) ?? null;
}

// ---------- OAuth ----------

export function pinterestAuthorizeUrl(state: string) {
  const { appId } = credentials();
  const url = new URL(AUTHORIZE);
  url.searchParams.set("client_id", appId);
  url.searchParams.set("redirect_uri", pinterestRedirectUri());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", PINTEREST_SCOPES.join(","));
  url.searchParams.set("state", state);
  return url.toString();
}

type TokenBody = {
  access_token?: string; refresh_token?: string; expires_in?: number; refresh_token_expires_in?: number; scope?: string;
  code?: number; message?: string; error?: string; error_description?: string;
};
async function tokenRequest(fields: Record<string, string>) {
  const { appId, secret } = credentials();
  const response = await fetch(`${API}/oauth/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(`${appId}:${secret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(fields),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const body = (await response.json().catch(() => ({}))) as TokenBody;
  if (!response.ok || !body.access_token) {
    const error = new Error(body.message || body.error_description || body.error || `Pinterest token request failed (${response.status})`) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  const now = Date.now();
  return {
    access: body.access_token,
    refresh: body.refresh_token ?? null,
    accessExpiresAt: new Date(now + (Number(body.expires_in) > 0 ? Number(body.expires_in) : 2_592_000) * 1000).toISOString(),
    refreshExpiresAt: Number(body.refresh_token_expires_in) > 0 ? new Date(now + Number(body.refresh_token_expires_in) * 1000).toISOString() : null,
    scopes: (body.scope ?? "").split(/[\s,]+/).filter(Boolean),
  };
}

async function markReconnect(storeId: string, message: string) {
  await connections().update({ status: "reconnect", last_error: message.slice(0, 300), updated_at: new Date().toISOString() }).eq("store_id", storeId);
}

/** A working access token, refreshed (and the rotated refresh token saved) when it's within two days of expiry. */
async function accessToken(storeId: string, force = false): Promise<string> {
  const row = await loadConnection(storeId);
  if (!row) throw new HttpError(409, "Connect your Pinterest account first.");
  if (row.status === "reconnect") throw new HttpError(409, "Pinterest needs you to connect your account again.");
  if (!force && Date.parse(row.access_expires_at) - Date.now() > 2 * 86_400_000) {
    const token = openToken(row.access_token);
    if (token) return token;
  }
  const refresh = openToken(row.refresh_token);
  if (!refresh) { await markReconnect(storeId, "Your Pinterest connection needs renewing."); throw new HttpError(409, "Pinterest needs you to connect your account again."); }
  let next: Awaited<ReturnType<typeof tokenRequest>>;
  try {
    next = await tokenRequest({ grant_type: "refresh_token", refresh_token: refresh });
  } catch (error) {
    const latest = await loadConnection(storeId);
    if (latest && latest.refresh_token !== row.refresh_token && latest.status === "connected") {
      const token = openToken(latest.access_token);
      if (token) return token;
    }
    const status = (error as { status?: number }).status;
    if (status && status < 500 && status !== 429) {
      await markReconnect(storeId, "Pinterest ended this connection. Connect your account again.");
      throw new HttpError(409, "Pinterest needs you to connect your account again.");
    }
    throw new HttpError(502, "Pinterest didn't respond. Please try again.");
  }
  const { data } = await connections().update({
    access_token: sealToken(next.access), refresh_token: sealToken(next.refresh ?? refresh), access_expires_at: next.accessExpiresAt,
    ...(next.refreshExpiresAt ? { refresh_expires_at: next.refreshExpiresAt } : {}),
    ...(next.scopes.length ? { scopes: next.scopes } : {}),
    status: "connected", last_error: null, updated_at: new Date().toISOString(),
  }).eq("store_id", storeId).eq("refresh_token", row.refresh_token).select("store_id");
  if (!(data as unknown[] | null)?.length) {
    const latest = await loadConnection(storeId);
    const token = latest ? openToken(latest.access_token) : null;
    if (token) return token;
  }
  return next.access;
}

// ---------- API ----------

/** Why a Pinterest call failed, in the categories the dashboard explains differently. */
export type PinterestProblem = "auth" | "permission" | "region" | "rate_limit" | "invalid" | "unavailable";
export class PinterestApiError extends HttpError {
  constructor(status: number, message: string, readonly problem: PinterestProblem, readonly upstream: number) { super(status, message); }
}
type ApiErrorBody = { code?: number; message?: string };
const clean = (text: string) => text.replace(/\s+/g, " ").slice(0, 240);

function classify(status: number, body: ApiErrorBody, retryAfter: string | null): PinterestApiError {
  const message = clean(body.message ?? "");
  if (status === 401) return new PinterestApiError(409, "Pinterest no longer accepts this connection. Connect your account again.", "auth", status);
  if (status === 403) {
    const scope = /scope|permission|authoriz/i.test(message);
    return new PinterestApiError(403, scope
      ? `Your Pinterest connection doesn't include this permission yet. Connect again to grant it. (Pinterest: ${message})`
      : `Pinterest doesn't allow this for your account or for PodStore's app access level yet. (Pinterest: ${message || "not permitted"})`, "permission", status);
  }
  if (status === 429) {
    const wait = Number(retryAfter);
    return new PinterestApiError(429, `Pinterest's rate limit was reached. Try again in ${Number.isFinite(wait) && wait > 0 ? `${Math.ceil(wait)} seconds` : "a minute"}.`, "rate_limit", status);
  }
  if (status === 400 && /region|country|market/i.test(message)) return new PinterestApiError(400, `Pinterest doesn't offer this for that market. (Pinterest: ${message})`, "region", status);
  if (status >= 500) return new PinterestApiError(502, "Pinterest isn't responding right now. Please try again shortly.", "unavailable", status);
  return new PinterestApiError(400, message ? `Pinterest didn't accept that: ${message}` : `Pinterest returned an error (${status}).`, "invalid", status);
}

type Query = Record<string, string | number | boolean | readonly (string | number)[] | null | undefined>;
function withQuery(path: string, query?: Query) {
  const url = new URL(`${API}${path}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === null || value === undefined || value === "") continue;
    if (Array.isArray(value)) for (const item of value) url.searchParams.append(key, String(item));
    else url.searchParams.set(key, String(value));
  }
  return url.toString();
}

/** One Pinterest API call with a workspace's token; retries once with a refreshed token after a 401. */
async function pin<T = unknown>(storeId: string, method: string, path: string, opts: { query?: Query; body?: unknown } = {}, retried = false): Promise<T> {
  const token = await accessToken(storeId, retried);
  const response = await fetch(withQuery(path, opts.query), {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(opts.body ? { "Content-Type": "application/json" } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  }).catch(() => { throw new PinterestApiError(502, "Pinterest didn't respond. Please try again.", "unavailable", 0); });
  if (response.status === 401 && !retried) return pin<T>(storeId, method, path, opts, true);
  if (response.status === 204) return undefined as T;
  const json = (await response.json().catch(() => ({}))) as unknown;
  if (!response.ok) {
    const problem = classify(response.status, json as ApiErrorBody, response.headers.get("retry-after") ?? response.headers.get("x-ratelimit-reset"));
    if (problem.problem === "auth") await markReconnect(storeId, "Pinterest stopped accepting this connection.");
    throw problem;
  }
  return json as T;
}

// ---------- Connecting ----------

export async function connectPinterest(storeId: string, ownerId: string, code: string) {
  const tokens = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: pinterestRedirectUri() }).catch(() => {
    throw new HttpError(400, "Pinterest didn't accept the connection. Please try again.");
  });
  if (!tokens.refresh) throw new HttpError(502, "Pinterest didn't send a refresh token. Please try again.");
  const account = await fetch(`${API}/user_account`, { headers: { Authorization: `Bearer ${tokens.access}` }, signal: AbortSignal.timeout(15_000), cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null) as { id?: string; username?: string; account_type?: string } | null;
  if (!account?.id) throw new HttpError(502, "Pinterest didn't say which account you connected. Please try again.");
  const now = new Date().toISOString();
  const { error } = await connections().upsert({
    store_id: storeId, pinterest_user_id: String(account.id).slice(0, 40), username: (account.username ?? "").slice(0, 100),
    account_type: (account.account_type ?? "").slice(0, 20), scopes: tokens.scopes,
    access_token: sealToken(tokens.access), refresh_token: sealToken(tokens.refresh), access_expires_at: tokens.accessExpiresAt,
    refresh_expires_at: tokens.refreshExpiresAt, status: "connected", last_error: null, connected_by: ownerId, connected_at: now, updated_at: now,
  }, { onConflict: "store_id" });
  if (error) throw new HttpError(503, "Your Pinterest connection couldn't be saved. Please try again.");
}

/** Forgets the tokens. Approved Pins that haven't gone out yet go back to drafts, so nothing publishes later. */
export async function disconnectPinterest(storeId: string) {
  await pins().update({ status: "draft", approved_at: null, approved_by: null, scheduled_at: null, updated_at: new Date().toISOString() })
    .eq("store_id", storeId).eq("status", "scheduled");
  await connections().delete().eq("store_id", storeId);
}

export async function setDailyPinLimit(storeId: string, raw: unknown) {
  const limit = Number(raw);
  if (!Number.isInteger(limit) || limit < 1 || limit > 25) throw new HttpError(400, "Choose between 1 and 25 Pins a day.");
  const { error } = await connections().update({ daily_pin_limit: limit, updated_at: new Date().toISOString() }).eq("store_id", storeId);
  if (error) throw new HttpError(503, "The setting couldn't be saved. Please try again.");
}

/** Keeps idle connections alive: refresh tokens expire after 60 days unless used. */
export async function refreshPinterestTokens(limit = 25) {
  const soon = new Date(Date.now() + 10 * 86_400_000).toISOString();
  const { data } = await connections().select("store_id").eq("status", "connected").or(`refresh_expires_at.lt.${soon},access_expires_at.lt.${soon}`).limit(limit);
  let refreshed = 0;
  for (const row of (data ?? []) as { store_id: string }[]) {
    try { await accessToken(row.store_id, true); refreshed++; } catch { /* marked for reconnecting where Pinterest refused */ }
  }
  return refreshed;
}

// ---------- Input checks ----------

const oneOf = <T extends string | number>(list: readonly T[], value: unknown, fallback?: T): T | undefined =>
  (list as readonly unknown[]).includes(value) ? (value as T) : fallback;
const manyOf = <T extends string>(list: readonly T[], value: unknown): T[] =>
  Array.isArray(value) ? [...new Set(value.filter((v): v is T => (list as readonly unknown[]).includes(v)))] : [];
const series = (raw: unknown) =>
  Object.entries(raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {})
    .filter(([date, value]) => /^\d{4}-\d{2}-\d{2}$/.test(date) && typeof value === "number" && Number.isFinite(value))
    .map(([date, value]) => ({ date, value: value as number }))
    .sort((a, b) => a.date.localeCompare(b.date));
const numberOrNull = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
function demographics(raw: unknown): Demographics | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const pick = (value: unknown) => value && typeof value === "object"
    ? Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, v]) => typeof v === "number").map(([k, v]) => [k, Math.round((v as number) * 1000) / 1000]))
    : undefined;
  const gender = pick(r.gender ?? r.gender_distribution), age = pick(r.age ?? r.age_distribution);
  return gender || age ? { ...(gender ? { gender } : {}), ...(age ? { age } : {}) } : null;
}
const result = <T>(items: T[], region: string): TrendResult<T> => ({ items, region, retrievedAt: new Date().toISOString(), source: "Pinterest Trends API" });

// ---------- Product research (live; never stored) ----------

export async function keywordTrends(storeId: string, input: Record<string, unknown>): Promise<TrendResult<KeywordTrend>> {
  const region = oneOf(TREND_REGIONS, input.region, "US")!;
  const type = oneOf(TREND_TYPES, input.type, "growing")!;
  const keywords = Array.isArray(input.keywords)
    ? [...new Set(input.keywords.filter((k): k is string => typeof k === "string").map((k) => k.trim().toLowerCase()).filter((k) => k.length >= 2 && k.length <= 60))].slice(0, 10)
    : [];
  const limit = Math.min(50, Math.max(1, Number.isInteger(input.limit) ? Number(input.limit) : 25));
  const raw = await pin<{ trends?: Record<string, unknown>[] }>(storeId, "GET", `/trends/keywords/${encodeURIComponent(region)}/top/${type}`, {
    query: {
      limit, include_demographics: true, normalize_against_group: input.normalize === true,
      interests: manyOf(TREND_INTERESTS, input.interests), genders: manyOf(TREND_GENDERS, input.genders), ages: manyOf(TREND_AGES, input.ages),
      include_keywords: keywords,
    },
  });
  const items = (raw?.trends ?? []).filter((t) => typeof t.keyword === "string").map((t) => ({
    keyword: (t.keyword as string).slice(0, 120),
    wow: numberOrNull(t.pct_growth_wow), mom: numberOrNull(t.pct_growth_mom), yoy: numberOrNull(t.pct_growth_yoy),
    series: series(t.time_series), predicted: series(t.predicted_time_series), demographics: demographics(t.demographics),
  }));
  return result(items, region);
}

export async function categoryTrends(storeId: string, input: Record<string, unknown>): Promise<TrendResult<CategoryTrend>> {
  const region = oneOf(CATEGORY_REGIONS, input.region, "US")!;
  const raw = await pin<Record<string, unknown>[]>(storeId, "GET", "/trends/product_categories/trending", {
    query: {
      region, verticals: manyOf(CATEGORY_VERTICALS, input.verticals), ages: manyOf(TREND_AGES, input.ages),
      genders: manyOf(CATEGORY_GENDERS, input.genders), engagement_type: oneOf(ENGAGEMENT_TYPES, input.engagement),
    },
  });
  const items = (Array.isArray(raw) ? raw : []).filter((c) => typeof c.product_category === "string").map((c) => ({
    category: c.product_category as string, label: humanize(c.product_category as string),
    relativeVolume: numberOrNull(c.percent_relative_volume), mom: numberOrNull(c.pct_change_mom),
    verticals: Array.isArray(c.verticals) ? (c.verticals as unknown[]).filter((v): v is string => typeof v === "string") : [],
    engagement: typeof c.engagement_type === "string" ? c.engagement_type : "ENGAGEMENT",
  }));
  return result(items, region);
}

export async function categoryDetail(storeId: string, input: Record<string, unknown>): Promise<TrendResult<CategoryDetail>> {
  const category = typeof input.category === "string" && /^[A-Z_]{2,60}$/.test(input.category) ? input.category : null;
  if (!category) throw new HttpError(400, "Choose a product category.");
  const region = oneOf(CATEGORY_REGIONS, input.region, "US")!;
  const raw = await pin<Record<string, unknown>[]>(storeId, "GET", "/trends/product_categories/details", {
    query: { product_categories: [category], region, lookback_window: oneOf(LOOKBACK_WINDOWS, Number(input.lookback), 365), engagement_type: oneOf(ENGAGEMENT_TYPES, input.engagement) },
  });
  const items = (Array.isArray(raw) ? raw : []).map((d) => ({
    category: String(d.product_category ?? category), label: humanize(String(d.product_category ?? category)),
    series: series(d.time_series), predicted: series(d.predicted_time_series),
    relatedSearches: Array.isArray(d.related_searches) ? (d.related_searches as unknown[]).filter((s): s is string => typeof s === "string").slice(0, 20) : [],
    demographics: demographics(d.demographics),
    highlights: Object.fromEntries(Object.entries((d.metrics_highlights as Record<string, unknown>) ?? {})
      .filter(([, v]) => typeof v === "number" || typeof v === "string" || v === null).map(([k, v]) => [k, v as number | string | null])),
  }));
  return result(items, region);
}

export async function featuredTopics(storeId: string, input: Record<string, unknown>): Promise<TrendResult<FeaturedTopic>> {
  const region = oneOf(CATEGORY_REGIONS, input.region, "US")!;
  const interest = typeof input.interest === "string" && /^[A-Z_]{2,30}$/.test(input.interest) ? input.interest : "ALL";
  const raw = await pin<{ trends?: Record<string, unknown>[] }[]>(storeId, "GET", "/trends/topics/featured", { query: { region, interest } });
  const items = (Array.isArray(raw) ? raw : []).flatMap((group) => group.trends ?? []).filter((t) => typeof t.title === "string").slice(0, 24).map((t) => ({
    id: String(t.id ?? t.title), title: (t.title as string).slice(0, 120), description: typeof t.description === "string" ? t.description.slice(0, 400) : "",
    images: (Array.isArray(t.pins) ? (t.pins as { src?: unknown }[]) : []).map((p) => p.src).filter((src): src is string => typeof src === "string" && src.startsWith("https://i.pinimg.com/")).slice(0, 3),
  }));
  return result(items, region);
}

export async function adAccounts(storeId: string) {
  const raw = await pin<{ items?: { id?: string; name?: string; country?: string; currency?: string }[] }>(storeId, "GET", "/ad_accounts", { query: { page_size: 25 } });
  return (raw?.items ?? []).filter((a) => typeof a.id === "string").map((a) => ({ id: a.id!, name: a.name ?? a.id!, country: a.country ?? null, currency: a.currency ?? null }));
}

export async function audienceInsights(storeId: string, input: Record<string, unknown>): Promise<AudienceInsight> {
  const account = typeof input.adAccountId === "string" && AD_ACCOUNT_ID.test(input.adAccountId) ? input.adAccountId : null;
  if (!account) throw new HttpError(400, "Choose an ad account.");
  const type = oneOf(AUDIENCE_TYPES, input.type, "YOUR_TOTAL_AUDIENCE")!;
  const raw = await pin<Record<string, unknown>>(storeId, "GET", `/ad_accounts/${account}/audience_insights`, { query: { audience_insight_type: type } });
  const values = (list: unknown): AudienceValue[] => (Array.isArray(list) ? list : []).filter((v) => v && typeof v === "object")
    .map((v) => ({ key: String((v as { key?: unknown }).key ?? ""), name: String((v as { name?: unknown }).name ?? (v as { key?: unknown }).key ?? ""), ratio: numberOrNull((v as { ratio?: unknown }).ratio) }))
    .filter((v) => v.name).slice(0, 30);
  const demo = (raw.demographics ?? {}) as Record<string, unknown>;
  return {
    type, date: typeof raw.date === "string" ? raw.date : null, size: numberOrNull(raw.size), sizeIsUpperBound: raw.size_is_upper_bound === true,
    categories: (Array.isArray(raw.categories) ? raw.categories : []).slice(0, 25).map((c: Record<string, unknown>) => ({
      key: String(c.key ?? ""), name: String(c.name ?? c.key ?? ""), ratio: numberOrNull(c.ratio), index: numberOrNull(c.index),
      subcategories: (Array.isArray(c.subcategories) ? c.subcategories : []).slice(0, 8).map((s: Record<string, unknown>) => ({
        key: String(s.key ?? ""), name: String(s.name ?? s.key ?? ""), ratio: numberOrNull(s.ratio), index: numberOrNull(s.index),
      })),
    })),
    demographics: { ages: values(demo.ages), genders: values(demo.genders), devices: values(demo.devices), countries: values(demo.countries), metros: values(demo.metros) },
  };
}

/** Saves a trend to the research board as the merchant's own idea: the keyword and a note, no Pinterest figures. */
export async function saveTrendIdea(storeId: string, input: Record<string, unknown>) {
  const keyword = typeof input.keyword === "string" ? input.keyword.trim().slice(0, 120) : "";
  if (keyword.length < 2) throw new HttpError(400, "Choose a trend to save.");
  const region = typeof input.region === "string" ? input.region.slice(0, 40) : "US";
  const kind = typeof input.kind === "string" ? input.kind.slice(0, 30) : "keyword trend";
  const { createResearch } = await import("./research");
  const note = `From Pinterest Trends (${kind}, ${region}), saved ${new Date().toISOString().slice(0, 10)}. Open Pinterest in PodStore for current figures; they aren't stored.`;
  return createResearch({ title: keyword.charAt(0).toUpperCase() + keyword.slice(1), notes: note }, storeId);
}

/** How many of the merchant's published products already mention the keyword (catalogue relevance). */
export async function catalogueMatches(storeId: string, keyword: string) {
  const words = keyword.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4).slice(0, 5);
  if (!words.length) return 0;
  const { data } = await getSupabase().from("products").select("name").eq("store_id", storeId).eq("status", "published").is("deleted_at", null).limit(500);
  return ((data ?? []) as { name: string }[]).filter((p) => words.some((w) => p.name.toLowerCase().includes(w))).length;
}

// ---------- Account, boards, catalogues, websites ----------

export async function accountSummary(storeId: string) {
  const end = new Date(), start = new Date(end.getTime() - 29 * 86_400_000);
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const raw = await pin<{ all?: { summary_metrics?: Record<string, number> } }>(storeId, "GET", "/user_account/analytics", {
    query: { start_date: day(start), end_date: day(end) },
  });
  const m = raw?.all?.summary_metrics ?? {};
  return {
    from: day(start), to: day(end),
    impressions: numberOrNull(m.IMPRESSION), saves: numberOrNull(m.SAVE), pinClicks: numberOrNull(m.PIN_CLICK), outboundClicks: numberOrNull(m.OUTBOUND_CLICK),
    engagementRate: numberOrNull(m.ENGAGEMENT_RATE),
  };
}

export async function listBoards(storeId: string) {
  const raw = await pin<{ items?: { id?: string; name?: string; privacy?: string; pin_count?: number }[] }>(storeId, "GET", "/boards", { query: { page_size: 100 } });
  return (raw?.items ?? []).filter((b) => typeof b.id === "string").map((b) => ({ id: b.id!, name: (b.name ?? "").slice(0, 180), privacy: b.privacy ?? "PUBLIC", pins: b.pin_count ?? null }));
}

export async function createBoard(storeId: string, input: Record<string, unknown>) {
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 180) : "";
  if (name.length < 2) throw new HttpError(400, "Give the board a name.");
  const description = typeof input.description === "string" ? input.description.trim().slice(0, 500) : "";
  const board = await pin<{ id?: string; name?: string }>(storeId, "POST", "/boards", { body: { name, description, privacy: "PUBLIC" } });
  if (!board?.id) throw new HttpError(502, "Pinterest didn't create the board. Please try again.");
  return { id: board.id, name: board.name ?? name };
}

export async function claimedWebsites(storeId: string) {
  const raw = await pin<{ items?: { website?: string; status?: string; verified_at?: string }[] }>(storeId, "GET", "/user_account/websites");
  return (raw?.items ?? []).filter((w) => typeof w.website === "string").map((w) => ({ website: w.website!, status: w.status || "unverified", verifiedAt: w.verified_at || null }));
}

/** The tag Pinterest looks for on a website this account claims. Reading it changes nothing at Pinterest. */
export async function fetchPinterestTag(storeId: string) {
  const raw = await pin<{ verification_code?: string; metatag?: string }>(storeId, "GET", "/user_account/websites/verification");
  const code = [raw?.metatag, raw?.verification_code].map((value) => verifyCodeFrom(value ?? "")).find((value) => VERIFY_CODE.test(value));
  if (!code) throw new HttpError(502, "Pinterest didn't give PodStore a tag to add. Copy it from Pinterest's claim screen and paste it here.");
  return code;
}

/** Puts Pinterest's tag on one storefront's pages, leaving its other Pinterest settings alone. */
export async function savePinterestCode(storeId: string, storefrontId: string, raw: unknown) {
  const code = verifyCodeFrom(typeof raw === "string" ? raw : "");
  if (!VERIFY_CODE.test(code)) throw new HttpError(400, "Paste the tag from Pinterest's claim screen: the whole p:domain_verify line, or just its code.");
  if (!(await listStorefronts(storeId)).some((front) => front.id === storefrontId)) throw new HttpError(404, "Choose one of your storefronts.");
  const { error } = await storefrontSettings().upsert({ storefront_id: storefrontId, store_id: storeId, verify_code: code, updated_at: new Date().toISOString() }, { onConflict: "storefront_id" });
  if (error) throw new HttpError(503, "The tag couldn't be saved. Please try again.");
}

/**
 * Asks Pinterest whether the storefront's address is claimed by this account, and remembers a yes. A no only forgets a
 * claim of this same address: one of an older address stays, so Channels keeps saying the store has moved.
 */
export async function checkPinterestClaim(storeId: string, storefrontId: string, url: string) {
  // Claiming a whole domain covers it with or without www; an address on PodStore must match exactly.
  const bare = (value: string) => value.replace(/^(https?:\/\/)?www\./i, "$1");
  const claimed = (await claimedWebsites(storeId)).some((site) => /^verified$/i.test(site.status) && sameWebsite(bare(site.website), bare(url)));
  const now = new Date().toISOString();
  const { error } = claimed
    ? await storefrontSettings().upsert({ storefront_id: storefrontId, store_id: storeId, website: url, claimed_at: now, updated_at: now }, { onConflict: "storefront_id" })
    : await storefrontSettings().update({ website: null, claimed_at: null, updated_at: now }).eq("store_id", storeId).eq("storefront_id", storefrontId).eq("website", url);
  if (error) throw new HttpError(503, "That couldn't be saved. Please try again.");
  return claimed;
}

export async function catalogFeeds(storeId: string) {
  const raw = await pin<{ items?: { id?: string; name?: string; location?: string; status?: string; format?: string; default_country?: string }[] }>(storeId, "GET", "/catalogs/feeds", { query: { page_size: 25 } });
  return (raw?.items ?? []).map((f) => ({ id: f.id ?? "", name: f.name ?? "", location: f.location ?? "", status: f.status ?? "", format: f.format ?? "", country: f.default_country ?? null }));
}

/** Optional reads for the overview: a missing permission or a failure shows as a note, not an error. */
async function soft<T>(load: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; message: string; problem: PinterestProblem | "error" }> {
  try { return { ok: true, value: await load() }; } catch (error) {
    return { ok: false, message: error instanceof HttpError ? error.message : "Couldn't load this from Pinterest.", problem: error instanceof PinterestApiError ? error.problem : "error" };
  }
}

// ---------- Storefront settings ----------

export type PinterestStorefrontPublic = { verifyCode: string | null; saveButton: boolean; tagId: string | null; conversions: boolean };

/** What a storefront's pages render. Only while the workspace has the app installed. */
export const pinterestForStorefront = cache(async (storeId: string, storefrontId: string | null | undefined): Promise<PinterestStorefrontPublic | null> => {
  if (!storefrontId) return null;
  if (!(await shopperApps(storeId)).includes("pinterest")) return null;
  const { data } = await storefrontSettings().select("*").eq("storefront_id", storefrontId).eq("store_id", storeId).maybeSingle();
  const row = data as PinterestStorefrontRow | null;
  if (!row) return null;
  return { verifyCode: row.verify_code, saveButton: row.save_button, tagId: row.tag_id, conversions: !!(row.tag_id && row.ad_account_id && row.conversion_token) };
});

export async function savePinterestStorefront(storeId: string, input: Record<string, unknown>) {
  const storefrontId = typeof input.storefrontId === "string" ? input.storefrontId : "";
  const owned = (await listStorefronts(storeId)).some((s) => s.id === storefrontId);
  if (!owned) throw new HttpError(404, "Choose one of your storefronts.");
  const { data: existing } = await storefrontSettings().select("*").eq("storefront_id", storefrontId).maybeSingle();
  const prev = existing as PinterestStorefrontRow | null;
  if (prev && prev.store_id !== storeId) throw new HttpError(404, "Choose one of your storefronts.");

  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  // Channels is where the website's tag is set; a save from here without one leaves it alone.
  const verify = input.verifyCode === undefined ? prev?.verify_code ?? "" : verifyCodeFrom(text(input.verifyCode));
  if (verify && !VERIFY_CODE.test(verify)) throw new HttpError(400, "Paste the code from Pinterest's Claim website screen (the content of the p:domain_verify tag).");
  const tag = text(input.tagId).replace(/\s/g, "");
  if (tag && !TAG_ID.test(tag)) throw new HttpError(400, "The Pinterest tag ID is the number in Ads Manager › Conversions › Tag manager, like 2612345678901.");
  const account = text(input.adAccountId).replace(/\s/g, "");
  if (account && !AD_ACCOUNT_ID.test(account)) throw new HttpError(400, "The ad account ID is the number in your Ads Manager address, like 549765432109.");
  const newToken = text(input.conversionToken);
  if (newToken && (newToken.length < 20 || newToken.length > 400 || /\s/.test(newToken))) throw new HttpError(400, "Paste the whole Conversions access token from Ads Manager › Conversions.");
  const conversionToken = input.clearConversionToken === true ? null : newToken ? sealConversion(newToken) : prev?.conversion_token ?? null;
  if (conversionToken && !account) throw new HttpError(400, "Add your ad account ID too: the Conversions API sends to that account.");

  const { error } = await storefrontSettings().upsert({
    storefront_id: storefrontId, store_id: storeId, verify_code: verify || null, save_button: input.saveButton === true,
    tag_id: tag || null, ad_account_id: account || null, conversion_token: conversionToken, updated_at: new Date().toISOString(),
  }, { onConflict: "storefront_id" });
  if (error) throw new HttpError(503, "The settings couldn't be saved. Please try again.");
}

// ---------- Conversions API ----------

/**
 * At cart checkout: keeps the request details Pinterest matches purchases with, only when the storefront
 * sends conversions and the shopper hasn't opted out. Cleared once the purchase is sent (or given up).
 */
export async function rememberPinterestAttribution(req: Request, storeId: string, storefrontId: unknown, checkoutId: unknown) {
  if (typeof storefrontId !== "string" || typeof checkoutId !== "string" || !/^[0-9a-f-]{36}$/.test(checkoutId)) return;
  const settings = await pinterestForStorefront(storeId, storefrontId).catch(() => null);
  if (!settings?.conversions || optedOut(req, { storeId, storefrontId })) return;
  const cookie = req.headers.get("cookie") ?? "";
  const epik = /(?:^|;\s*)_epik=([^;]{1,500})/.exec(cookie)?.[1] ?? null;
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip")?.trim() || null;
  const agent = req.headers.get("user-agent");
  const referer = req.headers.get("referer");
  let url: string | null = null;
  try { if (referer) url = new URL(referer).toString().slice(0, 2000); } catch { url = null; }
  const db = getSupabase();
  const { data } = await db.from("checkouts").select("attribution").eq("id", checkoutId).eq("store_id", storeId).maybeSingle();
  if (!data) return;
  const previous = ((data as { attribution: AdAttribution | null }).attribution ?? { ttclid: null, ttp: null, ip: null, userAgent: null, url: null }) as AdAttribution;
  const attribution: AdAttribution = {
    ...previous, pinterest: true,
    epik: epik && /^[\w.~:%-]+$/.test(epik) ? decodeURIComponent(epik) : null,
    ip: ip && ip.length <= 64 && /^[0-9a-fA-F:.]+$/.test(ip) ? ip : previous.ip,
    userAgent: agent && agent.length <= 500 ? agent : previous.userAgent,
    url: url ?? previous.url,
  };
  await db.from("checkouts").update({ attribution }).eq("id", checkoutId).eq("store_id", storeId);
}

/** The checkout event, matching the browser tag's event for the same order (event_id = checkout id). */
export function pinterestCheckoutEvent(checkout: Checkout, order: Order, attribution: AdAttribution, siteUrl: string) {
  const cart = checkout.cart_snapshot!;
  const hashed = (value: string | null | undefined) => (value ? [sha256(value.trim().toLowerCase())] : undefined);
  const address = order.shipping_address;
  const phone = e164(address?.phone)?.slice(1);
  const [first, ...rest] = (order.customer_name ?? "").trim().split(/\s+/).filter(Boolean);
  const contents = cart.lines.map((line) => ({ id: line.variantId ?? line.productId, item_name: line.name.slice(0, 150), item_price: (line.unitAmount / 100).toFixed(2), quantity: line.quantity }));
  return {
    data: [{
      event_name: "checkout", action_source: "web", event_time: Math.floor(Date.parse(order.created_at) / 1000), event_id: checkout.id,
      event_source_url: attribution.url ?? siteUrl, opt_out: false,
      user_data: {
        em: hashed(order.email),
        ...(phone ? { ph: [sha256(phone)] } : {}),
        ...(first ? { fn: hashed(first) } : {}),
        ...(rest.length ? { ln: hashed(rest.join(" ")) } : {}),
        ...(address?.city ? { ct: hashed(address.city.replace(/[^a-zA-Z]/g, "")) } : {}),
        ...(address?.state ? { st: hashed(address.state) } : {}),
        ...(address?.postal_code ? { zp: hashed(address.postal_code.replace(/\D/g, "").slice(0, 5)) } : {}),
        ...(address?.country ? { country: hashed(address.country) } : {}),
        ...(attribution.ip ? { client_ip_address: attribution.ip } : {}),
        ...(attribution.userAgent ? { client_user_agent: attribution.userAgent } : {}),
        ...(attribution.epik ? { click_id: attribution.epik } : {}),
      },
      custom_data: {
        currency: (order.currency ?? cart.currency).toUpperCase(), value: ((order.amount_total ?? checkout.amount) / 100).toFixed(2), order_id: order.id,
        num_items: cart.lines.reduce((sum, line) => sum + line.quantity, 0),
        content_ids: contents.map((c) => c.id), contents,
      },
    }],
  };
}

/**
 * After a storefront order is paid (lib/cart-fulfillment.ts): records the event once (the unique key stops
 * webhook repeats) and sends it. Never throws: ads measurement must not hold up an order.
 */
export async function queuePinterestPurchase(order: Order, checkout: Checkout) {
  try {
    const storefrontId = checkout.cart_snapshot?.storefrontId;
    if (!storefrontId) return;
    const settings = await pinterestForStorefront(order.store_id, storefrontId);
    if (!settings?.conversions) return;
    const attribution = checkout.attribution;
    const consented = !!attribution?.pinterest;
    const { data, error } = await events().insert({
      store_id: order.store_id, storefront_id: storefrontId, order_id: order.id, checkout_id: checkout.id, event_name: "checkout",
      event_id: checkout.id, value_minor: order.amount_total ?? checkout.amount, currency: (order.currency ?? "usd").toUpperCase(),
      status: consented ? "pending" : "skipped", test: !getDeployment().production, click_id: !!attribution?.epik,
      message: consented ? null : "Not sent: the shopper opted out of ad tracking, or conversions weren't set up when they checked out.",
    }).select("*").maybeSingle();
    if (error?.code === "23505" || !data) return; // already recorded by an earlier delivery
    if (consented) await deliverEvent(data as PinterestEventRow, order, checkout);
  } catch (error) {
    console.warn("Pinterest purchase not queued", { orderId: order.id, reason: error instanceof Error ? error.message.slice(0, 160) : "unknown" });
  }
}

async function deliverEvent(row: PinterestEventRow, order: Order, checkout: Checkout) {
  const { data: settings } = await storefrontSettings().select("*").eq("storefront_id", row.storefront_id).eq("store_id", row.store_id).maybeSingle();
  const s = settings as PinterestStorefrontRow | null;
  const token = s?.conversion_token ? openConversion(s.conversion_token) : null;
  const attribution = checkout.attribution;
  const finish = async (changes: Partial<PinterestEventRow>, forget: boolean) => {
    await events().update({ ...changes, attempts: row.attempts + 1 }).eq("id", row.id);
    if (forget) await getSupabase().from("checkouts").update({ attribution: null }).eq("id", checkout.id).eq("store_id", row.store_id);
  };
  if (!s?.ad_account_id || !token || !attribution?.pinterest) {
    await finish({ status: "skipped", message: "Conversions were turned off before this order could be sent." }, true);
    return;
  }
  const siteUrl = await publicSiteUrl(row.store_id, row.storefront_id).catch(() => getEnv().APP_URL);
  const test = !getDeployment().production;
  let status = 0, body: { num_events_processed?: number; events?: { status?: string; error_message?: string; warning_message?: string }[]; message?: string } = {};
  try {
    const response = await fetch(`${API}/ad_accounts/${s.ad_account_id}/events${test ? "?test=true" : ""}`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(pinterestCheckoutEvent(checkout, order, attribution, siteUrl)),
      signal: AbortSignal.timeout(10_000), cache: "no-store",
    });
    status = response.status;
    body = await response.json().catch(() => ({}));
  } catch {
    status = 0;
  }
  const processed = (body.num_events_processed ?? 0) > 0 && body.events?.[0]?.status !== "failed";
  if (status >= 200 && status < 300 && processed) {
    await finish({ status: "sent", http_status: status, sent_at: new Date().toISOString(), message: body.events?.[0]?.warning_message?.slice(0, 300) ?? null }, true);
    return;
  }
  const retryable = status === 0 || status === 429 || status >= 500;
  const giveUp = !retryable || row.attempts + 1 >= MAX_EVENT_ATTEMPTS;
  const reason = (body.events?.[0]?.error_message || body.message || (status ? `Pinterest returned ${status}` : "Pinterest didn't respond")).slice(0, 300);
  await finish({ status: "failed", http_status: status || null, message: giveUp ? reason : `${reason} (will retry)` }, giveUp);
}

/** Daily cron: retries events that failed for a passing reason, within three days. */
export async function retryPinterestEvents(limit = 50) {
  const since = new Date(Date.now() - 3 * 86_400_000).toISOString();
  const { data } = await events().select("*").in("status", ["pending", "failed"]).lt("attempts", MAX_EVENT_ATTEMPTS).gte("created_at", since)
    .like("message", "%(will retry)%").limit(limit);
  let sent = 0;
  for (const row of (data ?? []) as PinterestEventRow[]) {
    if (!row.order_id || !row.checkout_id) continue;
    const [{ data: order }, { data: checkout }] = await Promise.all([
      getSupabase().from("orders").select("*").eq("id", row.order_id).eq("store_id", row.store_id).maybeSingle(),
      getSupabase().from("checkouts").select("*").eq("id", row.checkout_id).eq("store_id", row.store_id).maybeSingle(),
    ]);
    if (!order || !checkout) continue;
    await deliverEvent(row, order as Order, checkout as Checkout);
    sent++;
  }
  return sent;
}

// ---------- Pins ----------

const PIN_IMAGE_PATH = "/api/pinterest/pin-image/";
export function pinImageUrl(productId: string, style: string) {
  return new URL(`${PIN_IMAGE_PATH}${encodeURIComponent(productId)}?style=${encodeURIComponent(style)}`, getEnv().APP_URL).toString();
}
const contentKey = (imageUrl: string, link: string) => createHash("sha256").update(`${imageUrl}\n${link.split("?")[0]}`).digest("hex");
const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const BOARD_ID = /^\d{1,30}$/;

export type PinnableProduct = {
  id: string; storefrontId: string | null; storefrontName: string; kind: "physical" | "digital"; name: string; tagline: string; url: string;
  price: number | null; currency: string; images: { url: string; label: string }[];
};

/**
 * The products a Pin can point to, with the pictures it may use: published products on a published
 * storefront (physical or digital), then single-product stores and digital products with a page of
 * their own. Ordinary Pins link to any of them; only physical products go in catalogue feeds.
 */
export async function pinnableProducts(storeId: string): Promise<PinnableProduct[]> {
  const [{ publishedSite }, { publicProductUrl }] = await Promise.all([import("./storefronts"), import("./domains")]);
  const fronts = (await listStorefronts(storeId)).filter((s) => s.site_published);
  // Without a storefront, siteProducts returns only products that aren't on one; each storefront's own
  // list comes from asking with that storefront.
  const products = (await siteProducts(storeId, true)).filter((p) => !p.draft);
  const app = getEnv().APP_URL;
  const absolute = (u: string) => (u.startsWith("https://") ? u : u.startsWith("/") ? new URL(u, app).toString() : "");
  const entry = (p: Awaited<ReturnType<typeof siteProducts>>[number], storefrontId: string | null, storefrontName: string, url: string): PinnableProduct => {
    const photos = [...new Set([...(p.images ?? []), ...(p.image ? [p.image] : []), ...p.variants.map((v) => v.image).filter((i): i is string => !!i)])]
      .map(absolute).filter((u) => u.startsWith("https://")).slice(0, 12);
    return {
      id: p.id, storefrontId, storefrontName, kind: p.kind === "digital" ? "digital" : "physical", name: p.name, tagline: p.tagline, url,
      price: p.price, currency: p.currency,
      images: [...PIN_STYLES.map((style) => ({ url: pinImageUrl(p.id, style), label: `PodStore pin design: ${style}` })), ...photos.map((u, i) => ({ url: u, label: `Product photo ${i + 1}` }))],
    };
  };
  const out: PinnableProduct[] = [];
  const seen = new Set<string>();
  for (const front of fronts.slice(0, 10)) {
    const site = await publishedSite(storeId, front.id).catch(() => null);
    if (!site) continue;
    const base = await publicSiteUrl(storeId, front.id);
    const listed = (await siteProducts(storeId, true, base, site).catch(() => [])).filter((p) => !p.draft);
    for (const p of listed.filter((x) => !seen.has(x.id)).slice(0, 200)) {
      seen.add(p.id);
      out.push(entry(p, front.id, site.name, `${base}/${p.kind === "physical" ? "s" : "p"}/${encodeURIComponent(p.slug)}`));
    }
  }
  for (const p of products.filter((x) => !seen.has(x.id) && !x.storefrontId).slice(0, 200)) {
    const url = await publicProductUrl({ id: p.id, slug: p.slug, kind: p.kind, store_id: storeId, storefront_id: null });
    out.push(entry(p, null, p.kind === "digital" ? "Digital product" : "Single-product store", url));
  }
  return out;
}

async function validDraft(storeId: string, input: Record<string, unknown>) {
  const productId = typeof input.productId === "string" ? input.productId : "";
  const product = (await pinnableProducts(storeId)).find((p) => p.id === productId);
  if (!product) throw new HttpError(400, "Choose one of your published products.");
  const imageUrl = typeof input.imageUrl === "string" ? input.imageUrl : "";
  if (!product.images.some((i) => i.url === imageUrl)) throw new HttpError(400, "Choose one of this product's pictures.");
  const campaign = text(input.campaign, 60);
  const link = new URL(product.url);
  link.searchParams.set("utm_source", "pinterest");
  link.searchParams.set("utm_medium", "social");
  if (campaign) link.searchParams.set("utm_campaign", campaign.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60));
  const boardId = typeof input.boardId === "string" && BOARD_ID.test(input.boardId) ? input.boardId : null;
  return {
    store_id: storeId, storefront_id: product.storefrontId, product_id: product.id, image_url: imageUrl,
    title: text(input.title, PIN_TITLE_MAX) || product.name.slice(0, PIN_TITLE_MAX),
    description: text(input.description, PIN_DESCRIPTION_MAX), alt_text: text(input.altText, PIN_ALT_MAX),
    link: link.toString(), board_id: boardId, board_name: boardId ? text(input.boardName, 180) || null : null, campaign: campaign || null,
    content_key: contentKey(imageUrl, link.toString()),
  };
}

export async function createPinDraft(storeId: string, ownerId: string, input: Record<string, unknown>) {
  const draft = await validDraft(storeId, input);
  const { data, error } = await pins().insert({ ...draft, status: "draft", created_by: ownerId }).select("*").single();
  if (error || !data) throw new HttpError(503, "The draft couldn't be saved. Please try again.");
  return data as PinterestPinRow;
}

async function ownPin(storeId: string, id: unknown) {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(400, "Choose a Pin.");
  const { data } = await pins().select("*").eq("id", id).eq("store_id", storeId).maybeSingle();
  if (!data) throw new HttpError(404, "That Pin wasn't found.");
  return data as PinterestPinRow;
}

/** Editing an approved Pin sends it back to draft: the merchant approves what will actually go out. */
export async function updatePinDraft(storeId: string, input: Record<string, unknown>) {
  const row = await ownPin(storeId, input.id);
  if (!["draft", "scheduled", "failed", "cancelled"].includes(row.status)) throw new HttpError(409, "This Pin can't be edited now.");
  const draft = await validDraft(storeId, input);
  const { error } = await pins().update({
    ...draft, status: "draft", approved_at: null, approved_by: null, scheduled_at: null, last_error: null, attempts: 0, updated_at: new Date().toISOString(),
  }).eq("id", row.id).eq("store_id", storeId).in("status", ["draft", "scheduled", "failed", "cancelled"]);
  if (error) throw new HttpError(503, "The Pin couldn't be saved. Please try again.");
}

/** The merchant's approval of one Pin, its board and when it goes out. */
export async function approvePin(storeId: string, ownerId: string, input: Record<string, unknown>) {
  const row = await ownPin(storeId, input.id);
  if (!["draft", "failed", "cancelled"].includes(row.status)) throw new HttpError(409, "Only drafts can be approved.");
  const connection = await loadConnection(storeId);
  if (!connection || connection.status !== "connected") throw new HttpError(409, "Connect your Pinterest account before approving Pins.");
  if (!row.board_id) throw new HttpError(400, "Choose a board for this Pin first.");
  if (!row.title.trim()) throw new HttpError(400, "Give the Pin a title first.");
  const when = input.publishNow === true ? new Date() : new Date(typeof input.scheduledAt === "string" ? input.scheduledAt : "");
  if (Number.isNaN(when.getTime())) throw new HttpError(400, "Choose when this Pin should go out.");
  if (when.getTime() < Date.now() - 5 * 60_000) throw new HttpError(400, "Choose a time from now on.");
  if (when.getTime() > Date.now() + 180 * 86_400_000) throw new HttpError(400, "Schedule within the next six months.");
  // Spacing: the same product's Pins at least 24 hours apart, so a feed isn't flooded with one thing.
  if (row.product_id) {
    const { data: near } = await pins().select("id,scheduled_at").eq("store_id", storeId).eq("product_id", row.product_id)
      .in("status", ["scheduled", "publishing", "published"]).neq("id", row.id)
      .gte("scheduled_at", new Date(when.getTime() - 86_400_000).toISOString()).lte("scheduled_at", new Date(when.getTime() + 86_400_000).toISOString()).limit(1);
    if ((near ?? []).length) throw new HttpError(409, "Another Pin for this product goes out within a day of that time. Space them at least 24 hours apart.");
  }
  const { error } = await pins().update({
    status: "scheduled", scheduled_at: when.toISOString(), approved_at: new Date().toISOString(), approved_by: ownerId, attempts: 0, last_error: null, updated_at: new Date().toISOString(),
  }).eq("id", row.id).eq("store_id", storeId).in("status", ["draft", "failed", "cancelled"]);
  if (error?.code === "23505") throw new HttpError(409, "This picture is already scheduled or published for this product. Choose a different picture.");
  if (error) throw new HttpError(503, "The Pin couldn't be approved. Please try again.");
  if (input.publishNow === true) {
    const { data } = await pins().select("*").eq("id", row.id).maybeSingle();
    if (data) await publishPin(data as PinterestPinRow);
  }
}

export async function cancelPin(storeId: string, id: unknown) {
  const row = await ownPin(storeId, id);
  if (!["draft", "scheduled", "failed"].includes(row.status)) throw new HttpError(409, "This Pin can't be cancelled now.");
  await pins().update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", row.id).eq("store_id", storeId).in("status", ["draft", "scheduled", "failed"]);
}

export async function deletePin(storeId: string, id: unknown) {
  const row = await ownPin(storeId, id);
  if (!["draft", "cancelled", "failed"].includes(row.status)) throw new HttpError(409, "Cancel this Pin before deleting it.");
  await pins().delete().eq("id", row.id).eq("store_id", storeId);
}

async function publishedToday(storeId: string) {
  const start = new Date(); start.setUTCHours(0, 0, 0, 0);
  const { count } = await pins().select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("status", "published").gte("published_at", start.toISOString());
  return count ?? 0;
}

/** Publishes one approved, due Pin. The status change is conditional, so two runs can't publish it twice. */
async function publishPin(row: PinterestPinRow): Promise<"published" | "deferred" | "failed" | "skipped"> {
  if (row.status !== "scheduled" || !row.approved_at || !row.board_id) return "skipped";
  const connection = await loadConnection(row.store_id);
  if (!connection || connection.status !== "connected") return "deferred";
  if ((await publishedToday(row.store_id)) >= connection.daily_pin_limit) return "deferred";
  const { data: claimed } = await pins().update({ status: "publishing", updated_at: new Date().toISOString() })
    .eq("id", row.id).eq("status", "scheduled").select("id");
  if (!(claimed as unknown[] | null)?.length) return "skipped";
  try {
    const created = await pin<{ id?: string }>(row.store_id, "POST", "/pins", {
      body: {
        board_id: row.board_id, title: row.title, description: row.description, link: row.link,
        ...(row.alt_text ? { alt_text: row.alt_text } : {}),
        media_source: { source_type: "image_url", url: row.image_url },
      },
    });
    if (!created?.id) throw new PinterestApiError(502, "Pinterest didn't confirm the Pin.", "unavailable", 0);
    await pins().update({ status: "published", pin_id: String(created.id), published_at: new Date().toISOString(), attempts: row.attempts + 1, last_error: null, updated_at: new Date().toISOString() }).eq("id", row.id);
    return "published";
  } catch (error) {
    const problem = error instanceof PinterestApiError ? error.problem : "unavailable";
    const message = (error instanceof HttpError ? error.message : "Pinterest didn't respond.").slice(0, 280);
    const attempts = row.attempts + 1;
    const transient = (problem === "rate_limit" || problem === "unavailable") && attempts < MAX_PIN_ATTEMPTS;
    await pins().update(transient
      ? { status: "scheduled", attempts, last_error: `${message} Retrying.`, scheduled_at: new Date(Date.now() + 2 ** attempts * 30 * 60_000).toISOString(), updated_at: new Date().toISOString() }
      : { status: "failed", attempts, last_error: message, updated_at: new Date().toISOString() }).eq("id", row.id);
    return transient ? "deferred" : "failed";
  }
}

/** Daily cron (and "publish due Pins" in the dashboard): publishes approved Pins whose time has come. */
export async function publishDuePins(limit = 40, storeId?: string) {
  const stale = new Date(Date.now() - 15 * 60_000).toISOString();
  // A run that died mid-publish: Pinterest may have the Pin, so ask the merchant to check rather than repeat it.
  let staleQuery = pins().update({ status: "failed", last_error: "Publishing was interrupted. Check your board on Pinterest before trying again." })
    .eq("status", "publishing").lt("updated_at", stale);
  if (storeId) staleQuery = staleQuery.eq("store_id", storeId);
  await staleQuery;
  let query = pins().select("*").eq("status", "scheduled").lte("scheduled_at", new Date().toISOString()).not("approved_at", "is", null).order("scheduled_at").limit(limit);
  if (storeId) query = query.eq("store_id", storeId);
  const { data } = await query;
  const tally = { published: 0, deferred: 0, failed: 0 };
  const { isSuspended } = await import("./workspace-access");
  for (const row of (data ?? []) as PinterestPinRow[]) {
    if (await isSuspended(row.store_id)) continue;
    const outcome = await publishPin(row);
    if (outcome !== "skipped") tally[outcome]++;
  }
  return tally;
}

export async function pinStats(storeId: string, ids: unknown) {
  const wanted = Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id)).slice(0, 10) : [];
  if (!wanted.length) return {};
  const { data } = await pins().select("id,pin_id,published_at").eq("store_id", storeId).in("id", wanted).eq("status", "published");
  const end = new Date(), start = new Date(Math.max(end.getTime() - 89 * 86_400_000, 0));
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const out: Record<string, { impressions: number | null; saves: number | null; pinClicks: number | null; outboundClicks: number | null } | { error: string }> = {};
  for (const row of (data ?? []) as { id: string; pin_id: string | null; published_at: string | null }[]) {
    if (!row.pin_id) continue;
    try {
      const from = row.published_at && Date.parse(row.published_at) > start.getTime() ? new Date(row.published_at) : start;
      const raw = await pin<{ all?: { summary_metrics?: Record<string, number>; lifetime_metrics?: Record<string, number> } }>(storeId, "GET", `/pins/${row.pin_id}/analytics`, {
        query: { start_date: day(from), end_date: day(end), metric_types: ["IMPRESSION", "SAVE", "PIN_CLICK", "OUTBOUND_CLICK"] },
      });
      const m = raw?.all?.summary_metrics ?? raw?.all?.lifetime_metrics ?? {};
      out[row.id] = { impressions: numberOrNull(m.IMPRESSION), saves: numberOrNull(m.SAVE), pinClicks: numberOrNull(m.PIN_CLICK), outboundClicks: numberOrNull(m.OUTBOUND_CLICK) };
    } catch (error) {
      out[row.id] = { error: error instanceof HttpError ? error.message : "Couldn't load stats." };
    }
  }
  return out;
}

// ---------- Overview ----------

export type PinterestOverview = Awaited<ReturnType<typeof pinterestOverview>>;

export async function pinterestOverview(storeId: string) {
  const [connection, fronts, settingsRows, pinRows, eventRows] = await Promise.all([
    loadConnection(storeId),
    listStorefronts(storeId),
    storefrontSettings().select("*").eq("store_id", storeId),
    pins().select("*").eq("store_id", storeId).order("created_at", { ascending: false }).limit(200),
    events().select("*").eq("store_id", storeId).gte("created_at", new Date(Date.now() - 30 * 86_400_000).toISOString()).order("created_at", { ascending: false }).limit(1000),
  ]);
  const settings = (settingsRows.data ?? []) as PinterestStorefrontRow[];
  const storefronts = await Promise.all(fronts.map(async (front) => {
    const s = settings.find((row) => row.storefront_id === front.id);
    return {
      id: front.id, name: (front.site_published as { name?: string } | null)?.name ?? (front.site_draft as { name?: string } | null)?.name ?? "Storefront",
      published: !!front.site_published, url: await publicSiteUrl(storeId, front.id),
      feedUrl: new URL(`/feeds/pinterest/${front.id}.xml`, getEnv().APP_URL).toString(),
      verifyCode: s?.verify_code ?? "", claimed: !!s?.claimed_at && sameWebsite(s.website, await publicSiteUrl(storeId, front.id)), saveButton: s?.save_button ?? false, tagId: s?.tag_id ?? "", adAccountId: s?.ad_account_id ?? "",
      hasConversionToken: !!s?.conversion_token,
    };
  }));
  const stores = await pinterestStores(storeId);
  const eventsList = (eventRows.data ?? []) as PinterestEventRow[];
  const live = connection?.status === "connected";
  const [account, websites, boards] = live
    ? await Promise.all([soft(() => accountSummary(storeId)), soft(() => claimedWebsites(storeId)), soft(() => listBoards(storeId))])
    : [null, null, null];
  const granted = connection?.scopes ?? [];
  return {
    configured: pinterestConfigured(),
    accessTier: pinterestAccessTier(),
    redirectUri: pinterestConfigured() ? pinterestRedirectUri() : null,
    connection: connection ? {
      username: connection.username, accountType: connection.account_type, status: connection.status, lastError: connection.last_error,
      connectedAt: connection.connected_at, dailyPinLimit: connection.daily_pin_limit,
      missingScopes: granted.length ? PINTEREST_SCOPES.filter((scope) => !granted.includes(scope)).map((scope) => ({ scope, use: SCOPE_USES[scope] })) : [],
    } : null,
    storefronts,
    stores,
    account, websites, boards,
    pins: ((pinRows.data ?? []) as PinterestPinRow[]).map((p) => ({
      id: p.id, productId: p.product_id, storefrontId: p.storefront_id, imageUrl: p.image_url, title: p.title, description: p.description,
      altText: p.alt_text, link: p.link, boardId: p.board_id, boardName: p.board_name, campaign: p.campaign, status: p.status,
      scheduledAt: p.scheduled_at, approvedAt: p.approved_at, pinId: p.pin_id, lastError: p.last_error, createdAt: p.created_at, publishedAt: p.published_at,
    })),
    events: eventsList.slice(0, 50).map((e) => ({ id: e.id, storefrontId: e.storefront_id, orderId: e.order_id, value: e.value_minor, currency: e.currency, status: e.status, test: e.test, clickId: e.click_id, attempts: e.attempts, httpStatus: e.http_status, message: e.message, createdAt: e.created_at, sentAt: e.sent_at })),
    commerce: {
      eventsSent: eventsList.filter((e) => e.status === "sent" && !e.test).length,
      revenueSent: eventsList.filter((e) => e.status === "sent" && !e.test).reduce((sum, e) => sum + (e.value_minor ?? 0), 0),
      clickOrders: eventsList.filter((e) => e.click_id && !e.test).length,
      clickRevenue: eventsList.filter((e) => e.click_id && !e.test).reduce((sum, e) => sum + (e.value_minor ?? 0), 0),
      currency: eventsList.find((e) => e.currency)?.currency ?? "USD",
    },
  };
}

/** Physical single-product stores: each has its own Pinterest feed. Digital products never go in a feed. */
const pinterestStores = async (storeId: string) => (await singleProductStores(storeId)).map((store) => ({
  ...store, feedUrl: new URL(`/feeds/pinterest/stores/${encodeURIComponent(store.id)}.xml`, getEnv().APP_URL).toString(),
}));

// ---------- Catalogue feed diagnostics ----------

/** What Pinterest will find in a storefront's or single-product store's feed: counts and the items it would reject or flag. */
export async function feedDiagnostics(storeId: string, target: { storefrontId?: unknown; productId?: unknown }) {
  const { storefrontFeed, standaloneFeed } = await import("./google-feed");
  let feed: Awaited<ReturnType<typeof storefrontFeed>>;
  if (typeof target.productId === "string") {
    const store = (await pinterestStores(storeId)).find((s) => s.id === target.productId);
    if (!store) throw new HttpError(404, "Choose one of your single-product stores.");
    feed = await standaloneFeed(store.id, "pinterest");
    if (!feed) return { available: false as const, reason: store.published ? "The store is offline, so the feed is empty to Pinterest." : "Publish this store first: Pinterest only lists published products." };
  } else {
    const front = (await listStorefronts(storeId)).find((s) => s.id === target.storefrontId);
    if (!front) throw new HttpError(404, "Choose one of your storefronts.");
    feed = await storefrontFeed(front.id, "pinterest");
    if (!feed) return { available: false as const, reason: front.site_published ? "The store is offline, so the feed is empty to Pinterest." : "Publish this storefront first: Pinterest only lists published products." };
  }
  const items = feed.items;
  const products = new Set(items.map((i) => i.groupId ?? i.id)).size;
  const problems: { level: "error" | "warning"; text: string; count: number }[] = [];
  const add = (level: "error" | "warning", text: string, count: number) => { if (count) problems.push({ level, text, count }); };
  add("error", "No picture: Pinterest rejects items without image_link", items.filter((i) => !i.image).length);
  add("error", "No price", items.filter((i) => !(i.price > 0)).length);
  add("warning", "Out of stock: listed but marked out_of_stock", items.filter((i) => i.soldOut).length);
  add("warning", "Description just repeats the title: write a real one for better matching", items.filter((i) => i.description.trim().toLowerCase() === i.title.trim().toLowerCase() || i.description.length < 30).length);
  add("warning", "Only one picture: extra pictures help Pins and Shopping ads", items.filter((i) => !i.extraImages.length).length);
  return {
    available: true as const, items: items.length, products, currency: [...new Set(items.map((i) => i.currency))].join(", ") || null,
    link: feed.link, problems,
    sample: items.slice(0, 3).map((i) => ({ id: i.id, title: i.title, price: i.price, currency: i.currency, image: i.image, link: i.link })),
  };
}

// ---------- Supplier matching ----------

/**
 * Real supplier products for a print-on-demand product type: Printful's catalogue (the workspace's own
 * connection) and CJdropshipping (where PodStore's CJ account serves this workspace). Each side reports
 * why it has nothing rather than guessing.
 */
/** The Printful catalogue category for one of our product types (word match on Printful's titles), or null. */
export async function printfulCategoryFor(storeId: string, typeKey: string) {
  const { PRODUCT_TYPES } = await import("./pinterest-shared");
  const type = PRODUCT_TYPES.find((t) => t.key === typeKey);
  if (!type) return null;
  const pf = await import("./printful");
  const categories = await pf.catalogCategories(storeId);
  const word = type.printful.toLowerCase();
  return categories.find((c) => c.title.toLowerCase().includes(word)) ?? categories.find((c) => word.split(/[\s-]+/).some((w) => w.length > 2 && c.title.toLowerCase().includes(w))) ?? null;
}

export async function supplierMatches(storeId: string, rawType: unknown) {
  const { PRODUCT_TYPES } = await import("./pinterest-shared");
  const type = PRODUCT_TYPES.find((t) => t.key === rawType);
  if (!type) throw new HttpError(400, "Choose a product type.");
  const printful = await (async () => {
    const { appInstalled } = await import("./workspace-apps");
    if (!(await appInstalled(storeId, "printful"))) return { status: "not_installed" as const };
    try {
      const pf = await import("./printful");
      const category = await printfulCategoryFor(storeId, type.key);
      if (!category) return { status: "no_match" as const };
      const page = await pf.catalogPage(storeId, 0, category.id);
      return {
        status: "ok" as const, category: { id: category.id, title: category.title }, total: page.total,
        products: page.products.slice(0, 6).map((p) => ({ id: p.id, name: p.name, brand: p.brand, image: p.image })),
      };
    } catch (error) {
      return { status: "error" as const, message: error instanceof HttpError ? error.message : "Printful's catalogue didn't load." };
    }
  })();
  const cj = await (async () => {
    const [{ STORE_ID }, { cjConfigured, searchCj }] = await Promise.all([import("./store-config"), import("./cj")]);
    if (storeId !== STORE_ID || !cjConfigured()) return { status: "unavailable" as const };
    try {
      const products = await searchCj(type.cj);
      return { status: "ok" as const, products: products.slice(0, 6).map((p) => ({ id: p.id, name: p.name, image: p.image, cost: p.cost, url: p.url, stock: p.stock ?? null, deliveryDays: p.deliveryDays ?? null })) };
    } catch (error) {
      return { status: "error" as const, message: error instanceof HttpError ? error.message : "CJ didn't respond." };
    }
  })();
  return { type: { key: type.key, label: type.label }, printful, cj };
}
