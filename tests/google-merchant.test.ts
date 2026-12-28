import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedPhysicalStore, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import {
  claimWebsite, CONTENT_SCOPE, connectGoogleMerchant, disconnectGoogleMerchant, fetchNow, googleMerchantAuthorizeUrl, googleMerchantOverview, linkAccount,
  merchantAccounts, merchantStatus, platformRegistration, registerPlatform, saveVerifyCode, syncProducts, unlinkAccount, VERIFY_SCOPE,
} from "../lib/google-merchant";
import { merchantVerifyCode } from "../lib/google-merchant-verify";
import { issueFix, sameWebsite } from "../lib/google-merchant-shared";
import { getOwnerId } from "../lib/auth";
import { getEnv } from "../lib/env";

const FRONT = "3aacc3d6-21c6-4223-b0ff-f87918085caf", OTHER = "7b1e2c34-5d6f-4a8b-9c0d-112233445566", OWNER = "owner-1";
const site = () => `${getEnv().APP_URL.replace(/\/$/, "")}/sites/${FRONT}`;
const feed = () => new URL(`/feeds/google/${FRONT}.xml`, getEnv().APP_URL).toString();
type Call = { method: string; url: string; body: Record<string, unknown> | null; auth: string | null; form: URLSearchParams | null };
let calls: Call[] = [];
let answer: (call: Call) => { status?: number; body?: unknown } | undefined;
const google = (status: number, message: string) => ({ status, body: { error: { message } } });
const token = (extra: object = {}) => ({ body: { access_token: "ACCESS-secret", refresh_token: "REFRESH-secret", expires_in: 3599, refresh_token_expires_in: 604799, scope: CONTENT_SCOPE, ...extra } });
const sent = (method: string, part: string) => calls.filter((call) => call.method === method && call.url.includes(part));
const row = () => state.google_merchant_storefronts.find((r) => r.storefront_id === FRONT)!;
const connection = () => state.google_merchant_connections[0];
const connect = async (storeId = STORE_ID, scope = CONTENT_SCOPE) => { const was = answer; answer = () => token({ scope }); await connectGoogleMerchant(storeId, OWNER, "code"); answer = was; calls = []; };
const link = (extra: object = {}) => state.google_merchant_storefronts.push({ storefront_id: FRONT, store_id: STORE_ID, account_id: "123456", account_name: "Hearth", verify_code: null, website: null, claimed_at: null, data_source: null, data_source_ours: false, last_fetch_at: null, ...extra });
const claimed = () => ({ website: site(), claimed_at: "2026-12-28T00:00:00Z" });
const SOURCE = "accounts/123456/dataSources/9";

beforeEach(() => {
  resetFakes();
  vi.stubEnv("GOOGLE_MERCHANT_CLIENT_ID", "client"); vi.stubEnv("GOOGLE_MERCHANT_CLIENT_SECRET", "merchant-secret");
  state.storefronts = [{ id: FRONT, store_id: STORE_ID, site_draft: { name: "Hearth" }, site_published: { name: "Hearth", productIds: [] }, is_primary: true, revision: 1, deleted_at: null, created_at: "2026-01-01" }] as never;
  state.workspace_apps = [{ store_id: STORE_ID, app_key: "google_merchant" }];
  calls = []; answer = () => undefined;
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init: RequestInit = {}) => {
    const form = init.body instanceof URLSearchParams ? init.body : null;
    const call: Call = { method: init.method ?? "GET", url: String(input), body: typeof init.body === "string" ? JSON.parse(init.body) : null, auth: new Headers(init.headers).get("authorization"), form };
    calls.push(call);
    const reply = answer(call) ?? { body: {} };
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200 });
  }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("connecting", () => {
  it("asks for Merchant Center and site verification only, with lasting access, and returns to the saved address", () => {
    const url = new URL(googleMerchantAuthorizeUrl("st"));
    expect(url.searchParams.get("scope")).toBe(`${CONTENT_SCOPE} ${VERIFY_SCOPE}`);
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("client_id")).toBe("client");
    expect(url.searchParams.get("redirect_uri")).toBe(new URL("/api/integrations/google-merchant/callback", getEnv().APP_URL).toString());
  });
  it("stores tokens encrypted and never hands them to the page", async () => {
    await connect();
    expect(JSON.stringify(connection())).not.toContain("secret");
    const page = await googleMerchantOverview(STORE_ID, OWNER);
    expect(page.connection).toMatchObject({ status: "connected" });
    expect(page.connection!.expiresAt).toBeTruthy();
    expect(JSON.stringify(page)).not.toMatch(/secret|v1\.|token/i);
  });
  it("refuses an approval without Merchant Center ticked, or without lasting access", async () => {
    answer = () => token({ scope: "openid" });
    await expect(connectGoogleMerchant(STORE_ID, OWNER, "c")).rejects.toThrow("wasn't ticked");
    answer = () => token({ refresh_token: undefined });
    await expect(connectGoogleMerchant(STORE_ID, OWNER, "c")).rejects.toThrow("lasting access");
    expect(state.google_merchant_connections).toHaveLength(0);
  });
  it("renews an old token, and shows Reconnect when Google ended the approval, without logging tokens", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await connect();
    connection().access_expires_at = "2020-01-01T00:00:00Z";
    answer = (call) => call.url.includes("/token") ? { body: { access_token: "NEXT", expires_in: 3599 } } : { body: { accounts: [] } };
    await merchantAccounts(STORE_ID);
    expect(calls.at(-1)!.auth).toBe("Bearer NEXT");
    connection().access_expires_at = "2020-01-01T00:00:00Z";
    answer = () => ({ status: 400, body: { error: "invalid_grant" } });
    await expect(merchantAccounts(STORE_ID)).rejects.toThrow("approval has ended");
    expect(connection().status).toBe("reconnect");
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/secret|NEXT/);
    log.mockRestore();
  });
  it("keeps the connection when Google is only having trouble", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await connect();
    connection().access_expires_at = "2020-01-01T00:00:00Z";
    answer = () => ({ status: 503 });
    await expect(merchantAccounts(STORE_ID)).rejects.toThrow("didn't respond");
    expect(connection().status).toBe("connected");
    log.mockRestore();
  });
  it("keeps the connection when Google renews the approval but still refuses the request", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await connect();
    answer = (call) => call.url.includes("oauth2") ? { body: { access_token: "NEXT", expires_in: 3599 } } : google(401, "Request had invalid authentication credentials.");
    await expect(merchantAccounts(STORE_ID)).rejects.toThrow("Your approval is fine");
    expect(calls).toHaveLength(3);
    expect(connection().status).toBe("connected");
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/secret|NEXT/);
    log.mockRestore();
  });
  it("doesn't mistake PodStore's missing registration for an ended approval", async () => {
    await connect();
    answer = () => google(401, "GCP project with id x is not registered with the merchant account.");
    await expect(merchantAccounts(STORE_ID)).rejects.toThrow("one-time registration");
    expect(connection().status).toBe("connected");
  });
});

describe("one merchant never reaches another's", () => {
  it("refuses every step on someone else's storefront", async () => {
    await connect(); await connect(OTHER); link({ ...claimed(), data_source: SOURCE, data_source_ours: true });
    const input = { storefrontId: FRONT, accountId: "777777", code: "abcdefghijklmnopqrstuvwxyz", removeSource: true };
    for (const step of [linkAccount, unlinkAccount, saveVerifyCode, claimWebsite, syncProducts, fetchNow, merchantStatus]) await expect(step(OTHER, input)).rejects.toThrow("wasn't found");
    expect(calls).toHaveLength(0);
    expect((await googleMerchantOverview(OTHER, OWNER)).storefronts).toEqual([]);
    await disconnectGoogleMerchant(OTHER, { removeSources: true });
    expect(sent("DELETE", "")).toHaveLength(0);
    expect(row().data_source).toBe(SOURCE);
    expect(state.google_merchant_connections.map((c) => c.store_id)).toEqual([STORE_ID]);
  });
});

describe("accounts", () => {
  it("links only an account Google confirms, once per workspace", async () => {
    await connect();
    answer = () => google(403, "The caller does not have access to the account");
    await expect(linkAccount(STORE_ID, { storefrontId: FRONT, accountId: "123456" })).rejects.toThrow("isn't allowed");
    expect(state.google_merchant_storefronts).toHaveLength(0);
    answer = () => ({ body: { name: "accounts/123456", accountId: "123456", accountName: "Hearth" } });
    await linkAccount(STORE_ID, { storefrontId: FRONT, accountId: "123456" });
    expect(row()).toMatchObject({ account_id: "123456", account_name: "Hearth" });
    row().storefront_id = "9253c8ed-9fa4-4646-912c-8ebccff1c1ea";
    await expect(linkAccount(STORE_ID, { storefrontId: FRONT, accountId: "123456" })).rejects.toThrow("Another of your storefronts");
    await expect(linkAccount(STORE_ID, { storefrontId: FRONT, accountId: "1/../2" })).rejects.toThrow("Choose a Merchant Center account");
  });
});

describe("the website", () => {
  it("sets and claims an empty one", async () => {
    await connect(); link();
    expect(await claimWebsite(STORE_ID, { storefrontId: FRONT })).toBeNull();
    expect(sent("PATCH", "/homepage")[0].body).toEqual({ uri: `${site()}/` });
    expect(sent("POST", "homepage:claim")[0].body).toEqual({ overwrite: false });
    expect((await googleMerchantOverview(STORE_ID, OWNER)).storefronts[0].claimed).toBe(true);
  });
  it("asks before replacing a website, and only replaces the one agreed to", async () => {
    await connect(); link();
    answer = (call) => call.method === "GET" ? { body: { uri: "https://old.example/", claimed: true } } : {};
    expect(await claimWebsite(STORE_ID, { storefrontId: FRONT })).toEqual({ needs: "replace_website", current: "https://old.example/" });
    expect(await claimWebsite(STORE_ID, { storefrontId: FRONT, replace: "https://other.example/" })).toMatchObject({ needs: "replace_website" });
    expect(sent("PATCH", "")).toHaveLength(0);
    expect(await claimWebsite(STORE_ID, { storefrontId: FRONT, replace: "https://old.example/" })).toBeNull();
    expect(sent("PATCH", "")).toHaveLength(1);
  });
  it("asks before taking over another account's claim", async () => {
    await connect(); link();
    answer = (call) => call.method === "GET" ? { body: { uri: `${site()}/` } } : call.body?.overwrite ? {} : google(400, "The homepage is already claimed by another account.");
    expect(await claimWebsite(STORE_ID, { storefrontId: FRONT })).toEqual({ needs: "take_over" });
    expect(row().claimed_at).toBeNull();
    expect(await claimWebsite(STORE_ID, { storefrontId: FRONT, takeOver: true })).toBeNull();
  });
  it("says when Google hasn't verified it, and leaves verifying to the merchant without that permission", async () => {
    await connect(); link();
    answer = (call) => call.url.includes(":claim") ? google(400, "The homepage is not verified.") : {};
    await expect(claimWebsite(STORE_ID, { storefrontId: FRONT })).rejects.toThrow("hasn't verified");
    expect(sent("POST", "siteVerification")).toHaveLength(0);
  });
  const verifying = async () => { await connect(STORE_ID, `${CONTENT_SCOPE} ${VERIFY_SCOPE}`); link(); };
  const TAG = { body: { token: '<meta name="google-site-verification" content="abcdefghijklmnopqrstuvwx-_1" />' } };
  it("verifies an unverified website by itself, then claims it", async () => {
    await verifying();
    let verified = false;
    answer = (call) => {
      if (call.url.endsWith("/v1/token")) return TAG;
      // Google visits the page during this call, so the tag must be on it already.
      if (call.url.includes("/webResource")) { expect(row().verify_code).toBe("abcdefghijklmnopqrstuvwx-_1"); verified = true; }
      return call.url.includes(":claim") && !verified ? google(400, "The homepage is not verified.") : {};
    };
    expect(await claimWebsite(STORE_ID, { storefrontId: FRONT })).toBeNull();
    expect(sent("POST", "/webResource")[0].body).toEqual({ site: { type: "SITE", identifier: `${site()}/` } });
    expect(row().claimed_at).toBeTruthy();
  });
  it("leaves an already verified website's tag alone", async () => {
    await verifying(); row().verify_code = "pasted-by-the-merchant-1";
    expect(await claimWebsite(STORE_ID, { storefrontId: FRONT })).toBeNull();
    expect(sent("POST", "siteVerification")).toHaveLength(0);
    expect(row().verify_code).toBe("pasted-by-the-merchant-1");
  });
  it("points to the manual steps when Google refuses, and tries only once", async () => {
    await verifying();
    const refuse = (status: number, message: string) => { answer = (call) => call.url.endsWith("/v1/token") ? TAG : call.url.includes("/webResource") ? google(status, message) : call.url.includes(":claim") ? google(400, "The homepage is not verified.") : {}; };
    refuse(400, "The necessary verification token could not be found on your site.");
    await expect(claimWebsite(STORE_ID, { storefrontId: FRONT })).rejects.toThrow("couldn't verify it");
    refuse(403, "Site Verification API has not been used in project 1 before or it is disabled.");
    await expect(claimWebsite(STORE_ID, { storefrontId: FRONT })).rejects.toThrow("Do it yourself");
    calls = []; refuse(200, "");
    await expect(claimWebsite(STORE_ID, { storefrontId: FRONT })).rejects.toThrow("hasn't verified");
    expect(sent("POST", ":claim")).toHaveLength(2);
    expect(row().claimed_at).toBeNull();
  });
  it("keeps the pasted tag for the storefront's page while the app is installed", async () => {
    await saveVerifyCode(STORE_ID, { storefrontId: FRONT, code: '<meta name="google-site-verification" content="abcdefghijklmnopqrstuvwx-_1" />' });
    expect(await merchantVerifyCode(STORE_ID, FRONT)).toBe("abcdefghijklmnopqrstuvwx-_1");
    expect(await merchantVerifyCode(OTHER, FRONT)).toBeNull();
    await expect(saveVerifyCode(STORE_ID, { storefrontId: FRONT, code: "<script>" })).rejects.toThrow("doesn't look like");
    state.workspace_apps = [];
    expect(await merchantVerifyCode(STORE_ID, FRONT)).toBeNull();
  });
});

describe("the product feed", () => {
  it("creates a daily US English source reading the storefront's feed, then fetches it", async () => {
    await connect(); link(claimed());
    answer = (call) => call.method === "POST" && call.url.endsWith("/dataSources") ? { body: { name: SOURCE } } : {};
    expect(await syncProducts(STORE_ID, { storefrontId: FRONT })).toEqual({ fetched: true, note: null });
    expect(sent("POST", "/dataSources")[0].body).toMatchObject({
      primaryProductDataSource: { contentLanguage: "en", feedLabel: "US", countries: ["US"] },
      fileInput: { fetchSettings: { enabled: true, frequency: "FREQUENCY_DAILY", fetchUri: feed() } },
    });
    expect(sent("POST", `${SOURCE}:fetch`)).toHaveLength(1);
    expect(row()).toMatchObject({ data_source: SOURCE, data_source_ours: true });
    await expect(fetchNow(STORE_ID, { storefrontId: FRONT })).rejects.toThrow("Google was asked");
  });
  it("needs a claimed website at the address the storefront has now", async () => {
    await connect(); link({ website: "https://old.example", claimed_at: "2026-01-01T00:00:00Z" });
    await expect(syncProducts(STORE_ID, { storefrontId: FRONT })).rejects.toThrow("Claim this storefront's website first");
    expect((await googleMerchantOverview(STORE_ID, OWNER)).storefronts[0]).toMatchObject({ claimed: false, claimedElsewhere: "https://old.example" });
  });
  it("asks before using a feed that's already there, and never edits or removes it", async () => {
    await connect(); link(claimed());
    const theirs = { name: "accounts/123456/dataSources/5", displayName: "My feed", primaryProductDataSource: {}, fileInput: { fetchSettings: { fetchUri: `https://x.example/feeds/sites/${FRONT}.xml` } } };
    answer = (call) => call.method === "GET" ? { body: { dataSources: [theirs] } } : {};
    expect(await syncProducts(STORE_ID, { storefrontId: FRONT })).toEqual({ needs: "adopt", source: { name: theirs.name, title: "My feed" } });
    expect(calls.every((call) => call.method === "GET")).toBe(true);
    await syncProducts(STORE_ID, { storefrontId: FRONT, adopt: theirs.name });
    await syncProducts(STORE_ID, { storefrontId: FRONT });
    await unlinkAccount(STORE_ID, { storefrontId: FRONT, removeSource: true });
    expect([...sent("PATCH", ""), ...sent("DELETE", ""), ...calls.filter((c) => c.url.endsWith("/dataSources") && c.method === "POST")]).toEqual([]);
  });
  it("asks before adding a feed beside others, and keeps working when Google won't fetch yet", async () => {
    await connect(); link(claimed());
    answer = (call) => call.method === "GET" ? { body: { dataSources: [{ name: "accounts/123456/dataSources/5", displayName: "Shopify", primaryProductDataSource: {} }] } } : call.url.endsWith(":fetch") ? google(429, "quota") : { body: { name: SOURCE } };
    expect(await syncProducts(STORE_ID, { storefrontId: FRONT })).toEqual({ needs: "alongside", sources: ["Shopify"] });
    expect(row().data_source).toBeNull();
    expect(await syncProducts(STORE_ID, { storefrontId: FRONT, alongside: true })).toMatchObject({ fetched: false });
    expect(row().data_source).toBe(SOURCE);
  });
  it("removes PodStore's own feed only when asked", async () => {
    await connect(); link({ ...claimed(), data_source: SOURCE, data_source_ours: true });
    await unlinkAccount(STORE_ID, { storefrontId: FRONT });
    expect(sent("DELETE", "")).toHaveLength(0);
    expect(row()).toMatchObject({ account_id: null, data_source: null });
  });
});

describe("Google's review", () => {
  it("counts options and groups each problem under its product, in plain words", async () => {
    const { product } = seedPhysicalStore();
    product.storefront_id = FRONT;
    await connect(); link({ ...claimed(), data_source: SOURCE, data_source_ours: true });
    const [a, b] = state.product_variants.map((v) => v.id as string);
    const status = (context: string, key: string) => ({ reportingContext: context, [key]: ["US"] });
    const issue = (context: string, severity: string) => ({ code: "missing_age_group", attribute: "age group", severity, reportingContext: context, description: "Missing value [age group]", detail: "Add it", documentation: "https://support.google.com/merchants/answer/1", applicableCountries: ["US"] });
    answer = (call) => call.url.includes("fileUploads") ? { body: { processingState: "SUCCEEDED", itemsTotal: "3", uploadTime: "2026-12-28T06:00:00Z", issues: [{ title: "Bad", description: "d", count: "2", documentationUri: "javascript:alert(1)" }] } }
      : { body: { products: [
        { offerId: a, dataSource: SOURCE, productStatus: { destinationStatuses: [status("FREE_LISTINGS", "approvedCountries"), status("SHOPPING_ADS", "disapprovedCountries")] } },
        { offerId: b, dataSource: SOURCE, productStatus: { destinationStatuses: [status("FREE_LISTINGS", "disapprovedCountries")], itemLevelIssues: [issue("SHOPPING_ADS", "NOT_IMPACTED"), issue("FREE_LISTINGS", "DISAPPROVED"), { description: "Only in Canada", applicableCountries: ["CA"] }] } },
        { offerId: "gone", dataSource: SOURCE },
        { offerId: "theirs", dataSource: "accounts/123456/dataSources/5", productStatus: { destinationStatuses: [status("FREE_LISTINGS", "disapprovedCountries")] } },
      ] } };
    const result = await merchantStatus(STORE_ID, { storefrontId: FRONT });
    expect(result.listings).toEqual({ approved: 1, pending: 1, disapproved: 1 });
    expect(result.ads).toEqual({ approved: 0, pending: 0, disapproved: 1 });
    expect(result.fetch).toMatchObject({ state: "done", items: 3 });
    expect(result.fetch.problems[0]).toMatchObject({ count: 2, docs: null });
    expect(result.products).toHaveLength(1);
    expect(result.products[0]).toMatchObject({ id: product.id, options: 2, disapproved: 1, issues: [{ severity: "stops", options: 1, title: "Missing value [age group]", fix: "Set the age group under Google product details." }] });
  });
  it("keeps products Google is still processing or reviewing apart from real problems", async () => {
    const { product } = seedPhysicalStore();
    product.storefront_id = FRONT;
    await connect(); link({ ...claimed(), data_source: SOURCE, data_source_ours: true });
    const [a, b] = state.product_variants.map((v) => v.id as string);
    const issue = (description: string) => ({ severity: "DISAPPROVED", reportingContext: "FREE_LISTINGS", description, applicableCountries: ["US"] });
    const waiting = [issue("Image processing or experiencing delays"), issue("Pending initial review")];
    const item = (offerId: string, issues: object[]) => ({ offerId, dataSource: SOURCE, productStatus: { destinationStatuses: [{ reportingContext: "FREE_LISTINGS", pendingCountries: ["US"] }], itemLevelIssues: issues } });
    let extra: object[] = [];
    answer = (call) => call.url.includes("fileUploads") ? { body: { processingState: "SUCCEEDED", itemsTotal: "2" } } : { body: { products: [item(a, waiting), item(b, [...waiting, ...extra])] } };
    expect(await merchantStatus(STORE_ID, { storefrontId: FRONT })).toMatchObject({ listings: { pending: 2, disapproved: 0 }, products: [], waiting: [{ id: product.id, options: 2 }] });
    extra = [issue("Missing value [age group]")];
    const mixed = await merchantStatus(STORE_ID, { storefrontId: FRONT });
    expect(mixed.waiting).toEqual([]);
    expect(mixed.products[0].issues.map((entry) => [entry.severity, entry.fix])).toEqual([["stops", "Set the age group under Google product details."], ["waiting", "Nothing to do yet: Google is still processing it."], ["waiting", "Nothing to do yet: Google is still reviewing it."]]);
  });
  it("suggests the right fix", () => {
    expect(issueFix({ attribute: "size", description: "Missing value [size]" })).toContain("size");
    expect(issueFix({ description: "Image size too small" })).toContain("photos");
    expect(issueFix({ description: "Missing shipping price" })).toContain("shipping");
    expect(issueFix({ description: "Something else entirely" })).toBeNull();
    expect(sameWebsite("https://Shop.example/", "http://shop.example")).toBe(true);
    expect(sameWebsite("https://a.example/sites/1", "https://a.example/sites/2")).toBe(false);
  });
});

describe("disconnecting", () => {
  it("revokes, deletes the tokens, leaves Merchant Center alone and keeps the website's tag", async () => {
    await connect(); link({ ...claimed(), verify_code: "abcdefghijklmnopqrstuvwx", data_source: SOURCE, data_source_ours: true });
    expect(await disconnectGoogleMerchant(STORE_ID, {})).toEqual({ revoked: true });
    expect(sent("POST", "/revoke")[0].form!.get("token")).toBe("REFRESH-secret");
    expect(sent("DELETE", "")).toHaveLength(0);
    expect(state.google_merchant_connections).toHaveLength(0);
    expect(row()).toMatchObject({ account_id: null, data_source: null, verify_code: "abcdefghijklmnopqrstuvwx" });
  });
  it("removes PodStore's feed when ticked, and deletes the tokens even if Google can't confirm", async () => {
    await connect(); link({ ...claimed(), data_source: SOURCE, data_source_ours: true });
    answer = (call) => call.url.includes("/revoke") ? { status: 503 } : {};
    expect(await disconnectGoogleMerchant(STORE_ID, { removeSources: true })).toEqual({ revoked: false });
    expect(sent("DELETE", SOURCE)).toHaveLength(1);
    expect(state.google_merchant_connections).toHaveLength(0);
  });
});

describe("PodStore's own registration", () => {
  const input = { accountId: "123-456-7890", email: "dev@example.com" };
  it("is the platform owner's alone, once", async () => {
    await connect();
    await expect(registerPlatform(STORE_ID, OWNER, input)).rejects.toThrow("Only PodStore's owner");
    await expect(platformRegistration(OTHER, getOwnerId())).rejects.toThrow("Only PodStore's owner");
    expect(calls).toHaveLength(0);
    answer = (call) => call.method === "GET" ? google(401, "GCP project is not registered with the merchant account") : {};
    expect(await registerPlatform(STORE_ID, getOwnerId(), input)).toEqual({ accountId: "1234567890" });
    expect(sent("POST", "registerGcp")[0]).toMatchObject({ body: { developerEmail: "dev@example.com" } });
    answer = () => ({ body: { name: "accounts/1234567890" } });
    await expect(registerPlatform(STORE_ID, getOwnerId(), input)).rejects.toThrow("already registered");
  });
});
