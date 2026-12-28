import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedPhysicalStore, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { getEnv } from "../lib/env";
import { adsTracking, channelAlerts } from "../lib/ads-tracking";
import { channelAction } from "../lib/channels";
import { searchConsoleCode } from "../lib/search-console";
import { connectGoogleMerchant, CONTENT_SCOPE, VERIFY_SCOPE } from "../lib/google-merchant";
import { connectPinterest, savePinterestStorefront } from "../lib/pinterest";

const FRONT = "3aacc3d6-21c6-4223-b0ff-f87918085caf", OTHER = "c0ffee00-0000-4000-8000-000000000000";
const CODE = "abcDEF1234567890abcDEF1234567890abcDEF12345", PIN_CODE = "0123456789abcdef0123456789abcdef";
const shared = () => `${getEnv().APP_URL.replace(/\/$/, "")}/sites/${FRONT}`;
let calls: string[] = [];
let answer: (method: string, url: string) => { status?: number; body?: unknown } | undefined;
const domain = (hostname: string) => { state.store_domains = [{ id: "d1", store_id: STORE_ID, storefront_id: FRONT, product_id: null, hostname, status: "active" }] as never; };
const cells = async () => (await adsTracking(STORE_ID)).sites.find((site) => site.id === FRONT)!.channels;
const act = (action: string, extra: object = {}, storeId = STORE_ID) => channelAction(storeId, { action, place: FRONT, ...extra });

beforeEach(() => {
  resetFakes();
  for (const [key, value] of Object.entries({ GOOGLE_MERCHANT_CLIENT_ID: "g", GOOGLE_MERCHANT_CLIENT_SECRET: "g", PINTEREST_APP_ID: "p", PINTEREST_APP_SECRET: "p", CUSTOM_DOMAINS_ENABLED: "true" })) vi.stubEnv(key, value);
  state.storefronts = [{ id: FRONT, store_id: STORE_ID, site_draft: { name: "Hearth" }, site_published: { name: "Hearth", productIds: [] }, is_primary: true, revision: 1, deleted_at: null, created_at: "2026-01-01" }] as never;
  state.workspace_apps = [{ store_id: STORE_ID, app_key: "google_merchant" }, { store_id: STORE_ID, app_key: "pinterest" }];
  calls = []; answer = () => undefined;
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init: RequestInit = {}) => {
    const method = init.method ?? "GET"; calls.push(`${method} ${input}`);
    const reply = answer(method, String(input)) ?? { body: {} };
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status ?? 200 });
  }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const google = async () => {
  answer = () => ({ body: { access_token: "a", refresh_token: "r", expires_in: 3599, scope: `${CONTENT_SCOPE} ${VERIFY_SCOPE}` } });
  await connectGoogleMerchant(STORE_ID, "owner-1", "code"); calls = [];
};
const pinterest = async (websites: { website: string; status: string }[] = []) => {
  answer = (_, url) => url.includes("oauth/token") ? { body: { access_token: "a", refresh_token: "r", expires_in: 3599, refresh_token_expires_in: 999999, scope: "user_accounts:read" } }
    : url.includes("websites/verification") ? { body: { verification_code: PIN_CODE, metatag: `<meta name="p:domain_verify" content="${PIN_CODE}"/>` } }
    : url.includes("/user_account/websites") ? { body: { items: websites } } : { body: { username: "hearth", id: "1" } };
  await connectPinterest(STORE_ID, "owner-1", "code"); calls = [];
};

describe("Search Console", () => {
  it("goes from set up, to tag added, to connected, with the tag live at once", async () => {
    expect((await cells()).console).toMatchObject({ state: "off", website: { tagged: false, own: false, auto: false } });
    await act("consoleCode", { code: `<meta name="google-site-verification" content="${CODE}" />` });
    expect(await searchConsoleCode(STORE_ID, FRONT)).toBe(CODE);
    expect((await cells()).console).toMatchObject({ state: "partial", website: { tagged: true } });
    await act("consoleDone");
    expect((await cells()).console).toMatchObject({ state: "server", website: { done: true, address: shared() } });
    await act("consoleUndo");
    expect((await cells()).console.state).toBe("partial");
  });
  it("needs attention after the store moves to a new domain, until the new address is added", async () => {
    await act("consoleCode", { code: CODE }); await act("consoleDone");
    domain("hearth.example.com");
    expect((await cells()).console).toMatchObject({ state: "attention", next: "Add the new address in Search Console." });
    expect(channelAlerts((await adsTracking(STORE_ID)).sites)).toMatchObject([{ id: FRONT, channels: [{ name: "Search Console" }] }]);
    await act("consoleDone");
    expect((await cells()).console.state).toBe("server");
    expect(channelAlerts((await adsTracking(STORE_ID)).sites)).toEqual([]);
  });
  it("counts a tag saved in the studio before Channels", async () => {
    state.storefronts[0].site_published = { name: "Hearth", productIds: [], googleVerification: CODE } as never;
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "seo" });
    expect((await cells()).console).toMatchObject({ state: "partial", website: { tagged: true } });
  });
  it("puts Google's tag on the store before asking Google to look, on the store's own domain only", async () => {
    await google();
    await expect(act("consoleVerify")).rejects.toThrow("own domain");
    domain("hearth.example.com");
    let live: string | null = null;
    answer = (method, url) => {
      if (url.includes("/token")) return { body: { method: "META", token: `<meta name="google-site-verification" content="${CODE}" />` } };
      if (method === "POST" && url.includes("webResource")) live = (state.search_console_sites[0]?.code as string) ?? null;
      return { body: {} };
    };
    await act("consoleVerify");
    expect(live).toBe(CODE);
  });
});

describe("Pinterest", () => {
  it("adds Pinterest's tag itself, then confirms the claim", async () => {
    await pinterest([{ website: shared(), status: "verified" }]);
    expect((await cells()).pinterest).toMatchObject({ state: "partial", website: { tagged: false, auto: true } });
    await act("pinterestTag");
    expect(state.pinterest_storefronts[0]).toMatchObject({ verify_code: PIN_CODE });
    await act("pinterestCheck");
    expect((await cells()).pinterest).toMatchObject({ state: "server", website: { done: true } });
    expect(calls.some((call) => call.startsWith("POST") && call.includes("websites"))).toBe(false);
  });
  it("keeps asking for attention when the new address isn't claimed yet", async () => {
    await pinterest([{ website: shared(), status: "verified" }]);
    await act("pinterestTag"); await act("pinterestCheck");
    domain("hearth.example.com");
    expect((await cells()).pinterest.state).toBe("attention");
    await expect(act("pinterestCheck")).rejects.toThrow("doesn't show this website as claimed yet");
    expect((await cells()).pinterest.state).toBe("attention");
  });
  it("keeps the tag when the ad settings are saved without it", async () => {
    await act("pinterestCode", { code: PIN_CODE });
    await savePinterestStorefront(STORE_ID, { storefrontId: FRONT, saveButton: true, tagId: "", adAccountId: "" });
    expect(state.pinterest_storefronts[0]).toMatchObject({ verify_code: PIN_CODE, save_button: true });
  });
});

describe("Google Merchant", () => {
  const link = (extra: object) => { state.google_merchant_storefronts = [{ storefront_id: FRONT, store_id: STORE_ID, account_id: "1", account_name: "H", verify_code: CODE, website: shared(), claimed_at: "2026-12-28T00:00:00Z", data_source: "accounts/1/dataSources/2", ...extra }] as never; };
  it("is connected at the claimed address and needs attention at a new one", async () => {
    await google(); link({});
    expect((await cells()).google.state).toBe("server");
    domain("hearth.example.com");
    expect((await cells()).google).toMatchObject({ state: "attention", label: "New address", href: `/admin/google-merchant?shop=${FRONT}` });
  });
  it("asks to reconnect when Google's approval ended", async () => {
    await google(); link({});
    state.google_merchant_connections[0].status = "reconnect";
    expect((await cells()).google).toMatchObject({ state: "attention", label: "Reconnect" });
  });
});

describe("one merchant never reaches another's", () => {
  it.each(["consoleCode", "consoleDone", "consoleUndo", "consoleVerify", "pinterestTag", "pinterestCode", "pinterestCheck"])("refuses %s on someone else's store", async (action) => {
    seedPhysicalStore({ status: "published" });
    state.workspace_apps.push({ store_id: OTHER, app_key: "google_merchant" }, { store_id: OTHER, app_key: "pinterest" });
    for (const place of [FRONT, "glow-lamp"]) await expect(act(action, { place, code: CODE }, OTHER)).rejects.toMatchObject({ status: 404 });
    expect(state.search_console_sites).toEqual([]); expect(state.pinterest_storefronts).toEqual([]);
    expect(calls).toEqual([]);
  });
  it("refuses an unpublished store and an unknown step", async () => {
    state.storefronts[0].site_published = null as never;
    await expect(act("consoleDone")).rejects.toThrow("Publish this store first");
    await expect(act("other")).rejects.toMatchObject({ status: 400 });
  });
});
