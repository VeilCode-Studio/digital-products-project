import "server-only";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { getEnv } from "./env";
import { open, seal } from "./secret-box";
import { listStorefronts } from "./storefronts";
import { publicSiteUrl } from "./site-domains";
import { parseGoogleVerification, SeoSettingsError } from "./seo-settings";
import { activeVariants, feedPath } from "./google-feed";
import { singleProductStores } from "./single-product-stores";
import { isPlatformAdmin } from "./platform-admin";
import { STORE_ID } from "./store-config";
import type { StoreSite } from "./store-site";
import {
  issueFix, sameWebsite, waitingOnGoogle,
  type MerchantAccount, type MerchantIssue, type MerchantOverview, type MerchantProduct, type MerchantQuestion, type MerchantStatus, type StatusCounts,
} from "./google-merchant-shared";

// Google Merchant Center (Merchant API v1), an installable app.
//
// - Each workspace connects its own Google account over OAuth with GOOGLE_MERCHANT_CLIENT_ID / _SECRET, a client
//   of its own, separate from Google sign-in. Tokens are stored encrypted, never logged and never sent to a browser.
// - Every read and write here is keyed by the signed-in workspace, and an account is linked only after Google
//   confirms the connected person can open it.
// - Nothing already in the merchant's account is changed without a yes: those steps return a question
//   (MerchantQuestion) and wait. Only a data source PodStore created is ever changed or removed.
// - Product statuses are read live and not stored.
// - Google needs PodStore's own Cloud project registered once, on PodStore's own Merchant Center account
//   (registerPlatform). Merchants never do that; their access comes from their approval.

const API = "https://merchantapi.googleapis.com";
const PURPOSE = "google-merchant-oauth";
export const CONTENT_SCOPE = "https://www.googleapis.com/auth/content";
/** Lets PodStore verify a website for the merchant. They may untick it: the app then shows the steps to do it by hand. */
export const VERIFY_SCOPE = "https://www.googleapis.com/auth/siteverification.verify_only";
/** Asked for when the merchant presses Connect Google, and at no other time. */
export const MERCHANT_SCOPES = [CONTENT_SCOPE, VERIFY_SCOPE];
const MAX_PRODUCT_PAGES = 5, FETCH_GAP_MINUTES = 10;

export const googleMerchantConfigured = () => !!process.env.GOOGLE_MERCHANT_CLIENT_ID?.trim() && !!process.env.GOOGLE_MERCHANT_CLIENT_SECRET?.trim();
function credentials() {
  const id = process.env.GOOGLE_MERCHANT_CLIENT_ID?.trim(), secret = process.env.GOOGLE_MERCHANT_CLIENT_SECRET?.trim();
  if (!id || !secret) throw new HttpError(503, "Google Merchant Center isn't set up on PodStore yet. Please try again later.");
  return { id, secret };
}
/** The address Google returns to; it must match the one saved on the OAuth client exactly. */
export const googleMerchantRedirectUri = () => new URL("/api/integrations/google-merchant/callback", getEnv().APP_URL).toString();

const sealToken = (value: string) => seal(value, credentials().secret, PURPOSE);
const openToken = (value: string) => open(value, credentials().secret, PURPOSE);

export type GoogleMerchantConnection = {
  store_id: string; access_token: string; refresh_token: string; access_expires_at: string; refresh_expires_at: string | null;
  scopes: string[]; status: "connected" | "reconnect"; last_error: string | null; connected_by: string | null; connected_at: string; updated_at: string;
};
export type GoogleMerchantStorefrontRow = {
  storefront_id: string; store_id: string; account_id: string | null; account_name: string | null; verify_code: string | null;
  website: string | null; claimed_at: string | null; data_source: string | null; data_source_ours: boolean; last_fetch_at: string | null; updated_at: string;
};
const connections = () => getSupabase().from("google_merchant_connections");
const links = () => getSupabase().from("google_merchant_storefronts");
const now = () => new Date().toISOString();

async function loadConnection(storeId: string): Promise<GoogleMerchantConnection | null> {
  const { data, error } = await connections().select("*").eq("store_id", storeId).maybeSingle();
  if (error) throw new HttpError(503, "Your Google connection couldn't be loaded. Please try again.");
  return (data as GoogleMerchantConnection | null) ?? null;
}
/** The connection's state for the Connections page, without tokens. */
export async function googleMerchantAccount(storeId: string) {
  const row = await loadConnection(storeId);
  return row ? { status: row.status, lastError: row.last_error, connectedAt: row.connected_at } : null;
}

/** The saved state of every storefront's Merchant Center setup, for Channels: no call to Google, no tokens. */
export async function googleMerchantLinks(storeId: string) {
  if (!googleMerchantConfigured()) return { connection: null, links: new Map<string, GoogleMerchantStorefrontRow>(), canVerify: false };
  const [connection, rows] = await Promise.all([loadConnection(storeId), links().select("*").eq("store_id", storeId)]);
  if (rows.error) throw new HttpError(503, "Your Merchant Center settings couldn't be loaded. Please try again.");
  return {
    connection: connection ? { status: connection.status } : null,
    links: new Map(((rows.data ?? []) as GoogleMerchantStorefrontRow[]).map((row) => [row.storefront_id, row])),
    canVerify: connection?.status === "connected" && connection.scopes.includes(VERIFY_SCOPE),
  };
}

// ---------- OAuth ----------

export function googleMerchantAuthorizeUrl(state: string) {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  for (const [key, value] of Object.entries({
    client_id: credentials().id, redirect_uri: googleMerchantRedirectUri(), response_type: "code", scope: MERCHANT_SCOPES.join(" "),
    // offline with consent: Google sends a refresh token every time, including on a reconnect.
    access_type: "offline", prompt: "consent", state,
  })) url.searchParams.set(key, value);
  return url.toString();
}

type TokenBody = { access_token?: string; refresh_token?: string; expires_in?: number; refresh_token_expires_in?: number; scope?: string; error?: string };
class TokenError extends Error { constructor(readonly code: string, readonly status: number) { super(`Google token request failed: ${code}`); } }

async function tokenRequest(fields: Record<string, string>) {
  const { id, secret } = credentials();
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ client_id: id, client_secret: secret, ...fields }), signal: AbortSignal.timeout(15_000), cache: "no-store",
  }).catch(() => { throw new TokenError("unreachable", 0); });
  const body = (await response.json().catch(() => ({}))) as TokenBody;
  if (!response.ok || !body.access_token) throw new TokenError(/^[a-z_]{1,40}$/.test(body.error ?? "") ? body.error! : "unknown", response.status);
  const after = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();
  return {
    access: body.access_token, refresh: body.refresh_token ?? null, scopes: (body.scope ?? "").split(/\s+/).filter(Boolean),
    accessExpiresAt: after(Number(body.expires_in) > 0 ? Number(body.expires_in) : 3600),
    refreshExpiresAt: Number(body.refresh_token_expires_in) > 0 ? after(Number(body.refresh_token_expires_in)) : null,
  };
}

/** Saves the approval Google just gave. A reconnect keeps the storefronts' links. */
export async function connectGoogleMerchant(storeId: string, ownerId: string, code: string) {
  const tokens = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: googleMerchantRedirectUri() }).catch((error: unknown) => {
    console.error("Google Merchant connect failed", error instanceof TokenError ? `${error.code} ${error.status}` : "unknown");
    throw new HttpError(502, "Google couldn't finish connecting. Press Connect Google again.");
  });
  // Google lets people untick a permission on its approval screen.
  if (!tokens.scopes.includes(CONTENT_SCOPE)) throw new HttpError(400, "Merchant Center access wasn't ticked on Google's screen. Connect again and leave it ticked.");
  if (!tokens.refresh) throw new HttpError(502, "Google didn't give lasting access. Press Connect Google again.");
  const { error } = await connections().upsert({
    store_id: storeId, access_token: sealToken(tokens.access), refresh_token: sealToken(tokens.refresh), access_expires_at: tokens.accessExpiresAt,
    refresh_expires_at: tokens.refreshExpiresAt, scopes: tokens.scopes, status: "connected", last_error: null, connected_by: ownerId, connected_at: now(), updated_at: now(),
  }, { onConflict: "store_id" });
  if (error) throw new HttpError(503, "The connection couldn't be saved. Please try again.");
}

const RECONNECT = "Google's approval has ended. Press Reconnect to approve it again.";
async function markReconnect(storeId: string, refreshToken: string) {
  await connections().update({ status: "reconnect", last_error: RECONNECT, updated_at: now() }).eq("store_id", storeId).eq("refresh_token", refreshToken);
}

/** A working access token, renewed when it has under five minutes left. */
async function accessToken(storeId: string, force = false): Promise<string> {
  const row = await loadConnection(storeId);
  if (!row) throw new HttpError(409, "Connect your Google account first.");
  if (row.status === "reconnect") throw new HttpError(409, RECONNECT);
  if (!force && Date.parse(row.access_expires_at) - Date.now() > 300_000) {
    const token = openToken(row.access_token);
    if (token) return token;
  }
  const refresh = openToken(row.refresh_token);
  if (!refresh) { await markReconnect(storeId, row.refresh_token); throw new HttpError(409, RECONNECT); }
  let next: Awaited<ReturnType<typeof tokenRequest>>;
  try {
    next = await tokenRequest({ grant_type: "refresh_token", refresh_token: refresh });
  } catch (error) {
    // invalid_grant: revoked, expired (every 7 days while PodStore's Google app is in Testing) or replaced.
    if (error instanceof TokenError && error.code === "invalid_grant") { await markReconnect(storeId, row.refresh_token); throw new HttpError(409, RECONNECT); }
    console.error("Google Merchant renewal failed", error instanceof TokenError ? `${error.code} ${error.status}` : "unknown");
    throw new HttpError(502, "Google didn't respond. Please try again.");
  }
  await connections().update({
    access_token: sealToken(next.access), access_expires_at: next.accessExpiresAt, ...(next.refresh ? { refresh_token: sealToken(next.refresh) } : {}),
    ...(next.refreshExpiresAt ? { refresh_expires_at: next.refreshExpiresAt } : {}), last_error: null, updated_at: now(),
  }).eq("store_id", storeId).eq("refresh_token", row.refresh_token);
  return next.access;
}

// ---------- API ----------

type Problem = "auth" | "refused" | "unregistered" | "permission" | "missing" | "busy" | "invalid" | "unavailable";
class GoogleApiError extends HttpError {
  constructor(status: number, message: string, readonly problem: Problem, readonly said: string) { super(status, message); }
}
function classify(status: number, body: unknown): GoogleApiError {
  const raw = (body as { error?: { message?: unknown } } | null)?.error?.message;
  const said = (typeof raw === "string" ? raw : "").replace(/\s+/g, " ").trim().slice(0, 240);
  if (/not registered/i.test(said)) return new GoogleApiError(503, "PodStore's one-time registration with Google isn't finished yet, so Merchant Center can't answer. Please try again later.", "unregistered", said);
  if (status === 401) return new GoogleApiError(409, RECONNECT, "auth", said);
  if (status === 403) return new GoogleApiError(403, `Google says this account isn't allowed to do that. Check that you're an admin of it in Merchant Center.${said ? ` (Google: ${said})` : ""}`, "permission", said);
  if (status === 404) return new GoogleApiError(404, "Google couldn't find that in Merchant Center any more.", "missing", said);
  if (status === 429) return new GoogleApiError(429, "Google's limit for these requests was reached. Please try again later.", "busy", said);
  if (status >= 500) return new GoogleApiError(502, "Google isn't responding right now. Please try again shortly.", "unavailable", said);
  return new GoogleApiError(400, said ? `Google didn't accept that: ${said}` : `Google returned an error (${status}).`, "invalid", said);
}

/** One Google call with the workspace's token; renews it and tries once more after a refusal. */
async function google<T>(storeId: string, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, body?: unknown, retried = false): Promise<T> {
  const token = await accessToken(storeId, retried);
  const response = await fetch(url.startsWith("https:") ? url : API + url, {
    method, headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(25_000), cache: "no-store",
  }).catch(() => { throw new GoogleApiError(502, "Google didn't respond. Please try again.", "unavailable", ""); });
  const json = (await response.json().catch(() => ({}))) as unknown;
  if (response.ok) return json as T;
  const problem = classify(response.status, json);
  if (problem.problem === "auth") {
    if (!retried) return google<T>(storeId, method, url, body, true);
    // Google renewed the token a moment ago, so the approval is good: an ended one fails in accessToken instead.
    // Seen for some minutes after PodStore's registration, so the connection is kept.
    console.error("Google Merchant refused a renewed token", response.status, problem.said);
    throw new GoogleApiError(503, `Google isn't letting PodStore in yet. Your approval is fine. This is normal for a few minutes after PodStore is registered, so wait five minutes and try again.${problem.said ? ` (Google: ${problem.said})` : ""}`, "refused", problem.said);
  }
  throw problem;
}

// ---------- Overview ----------

const siteName = (front: { site_published: unknown; site_draft: unknown }) => ((front.site_published ?? front.site_draft) as StoreSite | null)?.name ?? "Storefront";
const feedUrl = (storefrontId: string) => new URL(`/feeds/google/${storefrontId}.xml`, getEnv().APP_URL).toString();
const trimmed = (url: string) => url.replace(/\/$/, "");

/** Everything the page shows before asking Google anything. */
export async function googleMerchantOverview(storeId: string, ownerId: string): Promise<MerchantOverview> {
  const configured = googleMerchantConfigured();
  const [connection, rows, fronts, stores] = await Promise.all([
    configured ? loadConnection(storeId) : null,
    links().select("*").eq("store_id", storeId),
    listStorefronts(storeId),
    singleProductStores(storeId),
  ]);
  if (rows.error) throw new HttpError(503, "Your Merchant Center settings couldn't be loaded. Please try again.");
  const byId = new Map(((rows.data ?? []) as GoogleMerchantStorefrontRow[]).map((row) => [row.storefront_id, row]));
  const platform = new URL(getEnv().APP_URL).host;
  return {
    configured,
    connection: connection ? { status: connection.status, lastError: connection.last_error, connectedAt: connection.connected_at, expiresAt: connection.refresh_expires_at } : null,
    autoVerify: !!connection?.scopes.includes(VERIFY_SCOPE),
    platformOwner: isPlatformAdmin(ownerId) && storeId === STORE_ID,
    stores: stores.map(({ id, name, url, published }) => ({ id, name, url: trimmed(url), published, feedUrl: new URL(feedPath({ productId: id }), getEnv().APP_URL).toString() })),
    storefronts: await Promise.all(fronts.map(async (front) => {
      const row = byId.get(front.id), url = trimmed(await publicSiteUrl(storeId, front.id));
      const claimed = !!row?.claimed_at && sameWebsite(row.website, url);
      return {
        id: front.id, name: siteName(front), url, published: !!front.site_published, sharedAddress: new URL(url).host === platform, feedUrl: feedUrl(front.id),
        account: row?.account_id ? { id: row.account_id, name: row.account_name || `Account ${row.account_id}` } : null,
        verifyCode: row?.verify_code ?? null, claimed, claimedElsewhere: row?.claimed_at && !claimed ? row.website : null,
        dataSource: row?.data_source ? { id: row.data_source.split("/").at(-1)!, ours: row.data_source_ours } : null, lastFetchAt: row?.last_fetch_at ?? null,
      };
    })),
  };
}

/** One of the workspace's own storefronts, with its link. Anything else is "not found". */
async function ownStorefront(storeId: string, value: unknown) {
  const front = typeof value === "string" ? (await listStorefronts(storeId)).find((entry) => entry.id === value) : undefined;
  if (!front) throw new HttpError(404, "That storefront wasn't found.");
  const { data, error } = await links().select("*").eq("store_id", storeId).eq("storefront_id", front.id).maybeSingle();
  if (error) throw new HttpError(503, "Your Merchant Center settings couldn't be loaded. Please try again.");
  return { id: front.id, name: siteName(front), published: !!front.site_published, url: trimmed(await publicSiteUrl(storeId, front.id)), link: (data as GoogleMerchantStorefrontRow | null) ?? null };
}
async function linkedStorefront(storeId: string, value: unknown) {
  const front = await ownStorefront(storeId, value);
  if (!front.link?.account_id) throw new HttpError(409, "Choose a Merchant Center account for this storefront first.");
  return { ...front, link: front.link, account: front.link.account_id };
}
async function saveLink(storeId: string, storefrontId: string, change: Partial<GoogleMerchantStorefrontRow>) {
  const { error } = await links().upsert({ storefront_id: storefrontId, store_id: storeId, ...change, updated_at: now() }, { onConflict: "storefront_id" });
  if (error) throw new HttpError(503, "That couldn't be saved. Please try again.");
}

// ---------- Accounts ----------

type ApiAccount = { name?: string; accountId?: string; accountName?: string; homePageUri?: string; testAccount?: boolean };
const accountOf = (raw: ApiAccount): MerchantAccount | null => {
  const id = String(raw.accountId ?? raw.name?.split("/")[1] ?? "");
  return /^\d{1,20}$/.test(id) ? { id, name: (raw.accountName ?? "").trim().slice(0, 200) || `Account ${id}`, website: raw.homePageUri ?? null, test: raw.testAccount === true } : null;
};

/** The Merchant Center accounts the connected person can open. */
export async function merchantAccounts(storeId: string): Promise<MerchantAccount[]> {
  const found: MerchantAccount[] = [];
  let page = "";
  for (let i = 0; i < 4; i++) {
    const body = await google<{ accounts?: ApiAccount[]; nextPageToken?: string }>(storeId, "GET", `/accounts/v1/accounts?pageSize=250${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`);
    found.push(...(body.accounts ?? []).map(accountOf).filter((account) => account !== null));
    page = body.nextPageToken ?? "";
    if (!page) break;
  }
  return found;
}

export async function linkAccount(storeId: string, input: Record<string, unknown>) {
  const front = await ownStorefront(storeId, input.storefrontId);
  const id = typeof input.accountId === "string" && /^\d{1,20}$/.test(input.accountId) ? input.accountId : null;
  if (!id) throw new HttpError(400, "Choose a Merchant Center account.");
  if (front.link?.account_id === id) return;
  if (front.link?.data_source) throw new HttpError(409, "Unlink the account this storefront uses now before choosing another.");
  const { data, error } = await links().select("storefront_id").eq("store_id", storeId).eq("account_id", id);
  if (error) throw new HttpError(503, "Your Merchant Center settings couldn't be loaded. Please try again.");
  if (((data ?? []) as { storefront_id: string }[]).some((row) => row.storefront_id !== front.id))
    throw new HttpError(409, "Another of your storefronts uses that account. A Merchant Center account has one website, so each storefront needs its own.");
  // Google decides: only an account the connected person can open is ever linked.
  const account = accountOf(await google<ApiAccount>(storeId, "GET", `/accounts/v1/accounts/${id}`));
  if (!account || account.id !== id) throw new HttpError(404, "Google couldn't open that account.");
  await saveLink(storeId, front.id, { account_id: id, account_name: account.name, website: null, claimed_at: null, data_source: null, data_source_ours: false, last_fetch_at: null });
}

/** Forgets the account. PodStore's own data source is removed from Merchant Center only when asked. */
export async function unlinkAccount(storeId: string, input: Record<string, unknown>) {
  const front = await linkedStorefront(storeId, input.storefrontId);
  if (input.removeSource === true) await removeOurSource(storeId, front.link);
  await saveLink(storeId, front.id, { account_id: null, account_name: null, website: null, claimed_at: null, data_source: null, data_source_ours: false, last_fetch_at: null });
}
async function removeOurSource(storeId: string, link: GoogleMerchantStorefrontRow) {
  if (!link.data_source || !link.data_source_ours) return;
  await google(storeId, "DELETE", `/datasources/v1/${link.data_source}`).catch((error: unknown) => {
    if (!(error instanceof GoogleApiError && error.problem === "missing")) throw error;
  });
}

// ---------- Website ----------

type Homepage = { uri?: string; claimed?: boolean };
const homepage = (storeId: string, account: string) => google<Homepage>(storeId, "GET", `/accounts/v1/accounts/${account}/homepage`)
  .catch((error: unknown) => { if (error instanceof GoogleApiError && error.problem === "missing") return {} as Homepage; throw error; });

/** Saves Google's HTML tag (or file name) for the storefront; its home page shows it straight away. */
export async function saveVerifyCode(storeId: string, input: Record<string, unknown>) {
  const front = await ownStorefront(storeId, input.storefrontId);
  let code: string;
  try { code = parseGoogleVerification(input.code); } catch (error) { throw new HttpError(400, error instanceof SeoSettingsError ? error.message : "Paste the HTML tag Google gave you."); }
  await saveLink(storeId, front.id, { verify_code: code || null });
}

/** Google's own check, when the connection includes that permission: get a tag, show it, ask Google to look. */
const verifyByItself = (storeId: string, storefrontId: string, url: string) => verifyWithGoogle(storeId, url, (code) => saveLink(storeId, storefrontId, { verify_code: code }));

/** `save` puts Google's tag on the page before Google is asked to look. Channels uses this for Search Console too. */
export async function verifyWithGoogle(storeId: string, url: string, save: (code: string) => Promise<void>) {
  const site = { type: "SITE", identifier: `${url}/` }, api = "https://www.googleapis.com/siteVerification/v1";
  try {
    const { token } = await google<{ token?: string }>(storeId, "POST", `${api}/token`, { site, verificationMethod: "META" });
    let code = "";
    try { code = parseGoogleVerification(token); } catch { /* not a tag we know: reported below */ }
    if (!code) throw new HttpError(502, "Google didn't give PodStore a tag to add. Try again, or choose Do it yourself.");
    await save(code);
    await google(storeId, "POST", `${api}/webResource?verificationMethod=META`, { site });
  } catch (error) {
    if (error instanceof GoogleApiError && error.problem === "permission") throw new HttpError(503, "Google didn't let PodStore verify this website for you. Choose Do it yourself to finish.");
    if (error instanceof GoogleApiError && error.problem === "invalid") throw new HttpError(409, `Google visited ${url} but couldn't verify it. Wait a minute and try again, or choose Do it yourself.`);
    throw error;
  }
}

/** Makes the storefront the account's website and claims it. Asks before replacing a website or another account's claim. */
export async function claimWebsite(storeId: string, input: Record<string, unknown>): Promise<MerchantQuestion | null> {
  const front = await linkedStorefront(storeId, input.storefrontId);
  if (!front.published) throw new HttpError(409, "Publish this storefront first, so Google can visit it.");
  const claimed = () => saveLink(storeId, front.id, { website: front.url, claimed_at: now() });
  const current = await homepage(storeId, front.account);
  if (sameWebsite(current.uri, front.url)) {
    if (current.claimed) { await claimed(); return null; }
  } else {
    // The yes names the address it was about, so a website set in the meantime is never replaced.
    if (current.uri && input.replace !== current.uri) return { needs: "replace_website", current: current.uri };
    await google(storeId, "PATCH", `/accounts/v1/accounts/${front.account}/homepage?updateMask=uri`, { uri: `${front.url}/` });
  }
  // Claim first: a website the merchant has already verified keeps the tag it has.
  let canVerify = !!(await loadConnection(storeId))?.scopes.includes(VERIFY_SCOPE);
  for (;;) try {
    await google(storeId, "POST", `/accounts/v1/accounts/${front.account}/homepage:claim`, { overwrite: input.takeOver === true });
    break;
  } catch (error) {
    if (error instanceof GoogleApiError && (error.problem === "invalid" || error.problem === "permission")) {
      if (input.takeOver !== true && /another|already claimed|other account|overwrite/i.test(error.said)) return { needs: "take_over" };
      if (canVerify) { canVerify = false; await verifyByItself(storeId, front.id, front.url); continue; }
      if (/verif/i.test(error.said)) throw new HttpError(409, `Google hasn't verified ${front.url} for your Google account yet. If you just verified it, wait a minute and try again.`);
    }
    throw error;
  }
  await claimed();
  return null;
}

// ---------- Product feed ----------

type ApiSource = { name?: string; displayName?: string; primaryProductDataSource?: object; fileInput?: { fetchSettings?: { fetchUri?: string } } };
const SOURCE = /^accounts\/\d+\/dataSources\/\d+$/;

async function dataSources(storeId: string, account: string) {
  const all: ApiSource[] = [];
  let page = "";
  for (let i = 0; i < 5; i++) {
    const body = await google<{ dataSources?: ApiSource[]; nextPageToken?: string }>(storeId, "GET", `/datasources/v1/accounts/${account}/dataSources?pageSize=1000${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`);
    all.push(...(body.dataSources ?? []));
    page = body.nextPageToken ?? "";
    if (!page) break;
  }
  return all.filter((source) => !!source.name && SOURCE.test(source.name) && !!source.primaryProductDataSource);
}

/** Creates the daily data source (or uses the one there) and asks Google to fetch it now. */
export async function syncProducts(storeId: string, input: Record<string, unknown>): Promise<MerchantQuestion | { fetched: boolean; note: string | null }> {
  const front = await linkedStorefront(storeId, input.storefrontId);
  if (!front.published) throw new HttpError(409, "Publish this storefront first, so its products are in the feed.");
  if (!front.link.claimed_at || !sameWebsite(front.link.website, front.url)) throw new HttpError(409, "Claim this storefront's website first. Google refuses products from a website you haven't claimed.");
  const uri = feedUrl(front.id);
  const fetchSettings = { enabled: true, frequency: "FREQUENCY_DAILY", timeOfDay: { hours: 6 }, fetchUri: uri };
  const sources = await dataSources(storeId, front.account);
  const saved = sources.find((source) => source.name === front.link.data_source);
  if (saved) {
    // PodStore's address changed since: point its own source at the new one. A source it only uses is left alone.
    if (front.link.data_source_ours && saved.fileInput?.fetchSettings?.fetchUri !== uri)
      await google(storeId, "PATCH", `/datasources/v1/${saved.name}?updateMask=fileInput.fetchSettings`, { fileInput: { fetchSettings } });
  } else {
    // A feed added by hand earlier reads the same products; a second one would list everything twice.
    const ours = new RegExp(`/feeds/(?:google|sites|pinterest)/${front.id}\\.xml$`);
    const same = sources.find((source) => ours.test(source.fileInput?.fetchSettings?.fetchUri ?? ""));
    if (same) {
      if (input.adopt !== same.name) return { needs: "adopt", source: { name: same.name!, title: same.displayName || "Untitled" } };
      await saveLink(storeId, front.id, { data_source: same.name!, data_source_ours: false, last_fetch_at: null });
    } else {
      if (sources.length && input.alongside !== true) return { needs: "alongside", sources: sources.map((source) => source.displayName || "Untitled").slice(0, 10) };
      const created = await google<ApiSource>(storeId, "POST", `/datasources/v1/accounts/${front.account}/dataSources`, {
        displayName: `PodStore: ${front.name}`.slice(0, 100),
        primaryProductDataSource: { contentLanguage: "en", feedLabel: "US", countries: ["US"] },
        fileInput: { fetchSettings },
      });
      if (!created.name || !SOURCE.test(created.name)) throw new HttpError(502, "Google didn't confirm the product feed. Check Data sources in Merchant Center.");
      await saveLink(storeId, front.id, { data_source: created.name, data_source_ours: true, last_fetch_at: null });
    }
  }
  try {
    await fetchNow(storeId, { storefrontId: front.id });
    return { fetched: true, note: null };
  } catch (error) {
    // The feed is in place either way; Google fetches it every day.
    if (!(error instanceof HttpError)) throw error;
    return { fetched: false, note: `The product feed is set up, but Google didn't start fetching it now: ${error.message}` };
  }
}

export async function fetchNow(storeId: string, input: Record<string, unknown>) {
  const front = await linkedStorefront(storeId, input.storefrontId);
  if (!front.link.data_source) throw new HttpError(409, "Press Sync products first.");
  const minutes = front.link.last_fetch_at ? (Date.now() - Date.parse(front.link.last_fetch_at)) / 60_000 : Infinity;
  if (minutes < FETCH_GAP_MINUTES) throw new HttpError(429, `Google was asked ${minutes < 1 ? "a moment" : `${Math.floor(minutes)} min`} ago. Give it ${FETCH_GAP_MINUTES} minutes to read the feed.`);
  await google(storeId, "POST", `/datasources/v1/${front.link.data_source}:fetch`, {}).catch((error: unknown) => {
    if (error instanceof GoogleApiError && error.problem === "missing") throw new HttpError(409, "The product feed was removed in Merchant Center. Press Sync products to add it again.");
    if (error instanceof GoogleApiError && error.problem === "busy") throw new HttpError(429, "Google won't fetch again so soon. It reads the feed by itself every day.");
    throw error;
  });
  await saveLink(storeId, front.id, { last_fetch_at: now() });
}

// ---------- Status ----------

type ApiProduct = {
  offerId?: string; dataSource?: string; productAttributes?: { title?: string };
  productStatus?: {
    destinationStatuses?: { reportingContext?: string; approvedCountries?: string[]; pendingCountries?: string[]; disapprovedCountries?: string[] }[];
    itemLevelIssues?: { code?: string; severity?: string; attribute?: string; description?: string; detail?: string; documentation?: string; applicableCountries?: string[] }[];
  };
};
type ApiUpload = {
  processingState?: string; itemsTotal?: string | number; uploadTime?: string;
  issues?: { title?: string; description?: string; count?: string | number; documentationUri?: string; severity?: string }[];
};
const docsLink = (url: string | undefined) => (url && /^https:\/\/(?:[\w-]+\.)*google\.com\//.test(url) ? url : null);
const SEVERITY: Record<string, MerchantIssue["severity"]> = { DISAPPROVED: "stops", DEMOTED: "limits" };
const RANK = { stops: 0, limits: 1, note: 2, waiting: 3 };

/** One option's state in a place Google shows products, for the United States. */
function stateIn(product: ApiProduct, context: string): keyof StatusCounts | null {
  const status = product.productStatus?.destinationStatuses?.find((entry) => entry.reportingContext === context);
  if (!status) return null;
  return status.disapprovedCountries?.includes("US") ? "disapproved" : status.approvedCountries?.includes("US") ? "approved" : "pending";
}

/** Google's verdict on the storefront's products, read live. */
export async function merchantStatus(storeId: string, input: Record<string, unknown>): Promise<MerchantStatus> {
  const front = await linkedStorefront(storeId, input.storefrontId), source = front.link.data_source;
  if (!source) throw new HttpError(409, "Press Sync products first.");
  const readProducts = async () => {
    const found: ApiProduct[] = [];
    let page = "";
    for (let i = 0; i < MAX_PRODUCT_PAGES; i++) {
      const body = await google<{ products?: ApiProduct[]; nextPageToken?: string }>(storeId, "GET", `/products/v1/accounts/${front.account}/products?pageSize=1000${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`);
      // Only this feed's products: the account may hold others that aren't PodStore's business.
      found.push(...(body.products ?? []).filter((product) => product.dataSource === source));
      page = body.nextPageToken ?? "";
      if (!page) break;
    }
    return { found, partial: !!page };
  };
  const [{ found, partial }, upload, own] = await Promise.all([
    readProducts(),
    google<ApiUpload>(storeId, "GET", `/datasources/v1/${source}/fileUploads/latest`).catch((error: unknown) => {
      if (error instanceof GoogleApiError && error.problem === "missing") return null;
      throw error;
    }),
    ownOffers(storeId, front.id),
  ]);

  const listings: StatusCounts = { approved: 0, pending: 0, disapproved: 0 }, ads: StatusCounts = { approved: 0, pending: 0, disapproved: 0 };
  const products = new Map<string, MerchantProduct>();
  for (const item of found) {
    // Before Google decides, a product has no status at all: that's pending too.
    const state = stateIn(item, "FREE_LISTINGS") ?? stateIn(item, "SHOPPING_ADS") ?? "pending";
    listings[state]++;
    const ad = stateIn(item, "SHOPPING_ADS");
    if (ad) ads[ad]++;
    const known = own.get(item.offerId ?? "");
    const key = known?.id ?? `offer:${item.offerId}`;
    const row = products.get(key) ?? { id: known?.id ?? null, name: known?.name ?? item.productAttributes?.title ?? "A product no longer in PodStore", options: 0, disapproved: 0, pending: 0, issues: [] };
    products.set(key, row);
    row.options++;
    if (state !== "approved") row[state]++;
    const counted = new Set<string>();
    for (const raw of item.productStatus?.itemLevelIssues ?? []) {
      if (raw.applicableCountries?.length && !raw.applicableCountries.includes("US")) continue;
      const title = (raw.description || raw.code?.replace(/_/g, " ") || "Google reported a problem").slice(0, 200), severity = waitingOnGoogle(raw) ? "waiting" : SEVERITY[raw.severity ?? ""] ?? "note";
      // The same problem comes once per place it's shown; count each option once and keep the worst.
      const same = row.issues.find((entry) => entry.title === title);
      if (same) {
        if (!counted.has(title)) same.options++;
        if (RANK[severity] < RANK[same.severity]) same.severity = severity;
      } else row.issues.push({ title, detail: (raw.detail ?? "").slice(0, 400), fix: issueFix(raw), docs: docsLink(raw.documentation), severity, options: 1 });
      counted.add(title);
    }
  }
  // New products carry Google's own unfinished review and photo processing as an "issue". That isn't something to fix.
  const flagged = [...products.values()].filter((row) => row.issues.length || row.disapproved), onlyWaiting = (row: MerchantProduct) => !row.disapproved && row.issues.every((issue) => issue.severity === "waiting");
  const listed = flagged.filter((row) => !onlyWaiting(row)), quiet = [...products.values()].filter((row) => row.pending && onlyWaiting(row)).map(({ id, name, options }) => ({ id, name, options })).sort((a, b) => a.name.localeCompare(b.name));
  for (const row of listed) row.issues.sort((a, b) => RANK[a.severity] - RANK[b.severity]);
  listed.sort((a, b) => b.disapproved - a.disapproved || RANK[a.issues[0]?.severity ?? "note"] - RANK[b.issues[0]?.severity ?? "note"] || a.name.localeCompare(b.name));
  const state = upload?.processingState;
  return {
    listings, ads: ads.approved + ads.pending + ads.disapproved ? ads : null, total: found.length, partial, products: listed.slice(0, 200), waiting: quiet.slice(0, 200),
    fetch: {
      state: state === "SUCCEEDED" ? "done" : state === "FAILED" ? "failed" : state === "IN_PROGRESS" ? "running" : "none",
      at: upload?.uploadTime ?? null, items: Number(upload?.itemsTotal) || 0,
      problems: (upload?.issues ?? []).slice(0, 10).map((issue) => ({ title: (issue.title ?? "Google reported a problem").slice(0, 200), detail: (issue.description ?? "").slice(0, 400), count: Number(issue.count) || 0, docs: docsLink(issue.documentationUri) })),
    },
    checkedAt: now(),
  };
}

/** Google's offer IDs are our option IDs: which product each belongs to. */
async function ownOffers(storeId: string, storefrontId: string) {
  const { data, error } = await getSupabase().from("products").select("id,name").eq("store_id", storeId).eq("storefront_id", storefrontId).eq("kind", "physical").is("deleted_at", null);
  if (error) throw new HttpError(503, "Your products couldn't be loaded. Please try again.");
  const products = new Map(((data ?? []) as { id: string; name: string }[]).map((product) => [product.id, product]));
  const variants = products.size ? await activeVariants([...products.keys()]).catch(() => { throw new HttpError(503, "Your products couldn't be loaded. Please try again."); }) : [];
  return new Map(variants.map((variant) => [variant.id, products.get(variant.product_id)!]));
}

// ---------- Disconnecting ----------

/** Ends the approval with Google and deletes what's stored. Verification codes stay, so a claimed website stays verified. */
export async function disconnectGoogleMerchant(storeId: string, input: Record<string, unknown>) {
  const row = await loadConnection(storeId);
  const { data, error } = await links().select("*").eq("store_id", storeId);
  if (error) throw new HttpError(503, "Your Merchant Center settings couldn't be loaded. Please try again.");
  const linked = (data ?? []) as GoogleMerchantStorefrontRow[];
  if (input.removeSources === true && row) for (const link of linked) await removeOurSource(storeId, link);
  const refresh = row ? openToken(row.refresh_token) : null;
  let revoked = true;
  if (refresh) {
    const response = await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: refresh }), signal: AbortSignal.timeout(10_000), cache: "no-store",
    }).catch(() => null);
    // 400 means the approval had already ended.
    revoked = !!response && (response.ok || response.status === 400);
  }
  const cleared = await links().update({ account_id: null, account_name: null, website: null, claimed_at: null, data_source: null, data_source_ours: false, last_fetch_at: null, updated_at: now() }).eq("store_id", storeId);
  const deleted = await connections().delete().eq("store_id", storeId);
  if (cleared.error || deleted.error) throw new HttpError(503, "The connection couldn't be deleted. Please try again.");
  return { revoked };
}

// ---------- PodStore's one-time registration ----------

function requirePlatformWorkspace(storeId: string, ownerId: string) {
  if (!isPlatformAdmin(ownerId) || storeId !== STORE_ID) throw new HttpError(403, "Only PodStore's owner can do this.");
}
/** The Merchant Center account PodStore's Google Cloud project is registered with, if any. */
export async function platformRegistration(storeId: string, ownerId: string): Promise<{ accountId: string | null }> {
  requirePlatformWorkspace(storeId, ownerId);
  try {
    const { name } = await google<{ name?: string }>(storeId, "GET", "/accounts/v1/accounts:getAccountForGcpRegistration");
    return { accountId: name?.split("/")[1] ?? null };
  } catch (error) {
    if (error instanceof GoogleApiError && (error.problem === "unregistered" || error.problem === "missing")) return { accountId: null };
    throw error;
  }
}
/** Registers PodStore's project on PodStore's own account. Refuses when it is registered already. */
export async function registerPlatform(storeId: string, ownerId: string, input: Record<string, unknown>) {
  requirePlatformWorkspace(storeId, ownerId);
  const accountId = typeof input.accountId === "string" ? input.accountId.replace(/[\s-]/g, "") : "";
  const developerEmail = typeof input.email === "string" ? input.email.trim() : "";
  if (!/^\d{5,20}$/.test(accountId)) throw new HttpError(400, "Type PodStore's Merchant Center account number: digits only.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(developerEmail) || developerEmail.length > 254) throw new HttpError(400, "Type the email Google should send API notices to.");
  const current = await platformRegistration(storeId, ownerId);
  if (current.accountId) throw new HttpError(409, `PodStore is already registered, with account ${current.accountId}. Nothing was changed.`);
  await google(storeId, "POST", `/accounts/v1/accounts/${accountId}/developerRegistration:registerGcp`, { developerEmail });
  return { accountId };
}
