import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedStorefront, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import { brokenPromises, differingDetails, mergeDetails, trueClaims } from "../lib/store-details";
import { loadStoreDetails, saveStoreDetails } from "../lib/storefront-details";
import { createStore, loadStoreEditor, saveStore } from "../lib/manage-stores";
import { saveRequest, toDraft } from "../components/store-editor/draft";
import { deliveryOptions, ruleRates, settingsFor, parseShippingSettings } from "../lib/shipping-countries";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }) }));
import { GET as readRoute, POST as saveRoute } from "../app/api/admin/site/details/route";

const other = "5e46ab45-1909-4087-81f2-1004d7c46689";
const policies = {
  sellerName: "Hearth Ltd", sellerAddress: "", governingLaw: "England and Wales", processingDays: { min: 1, max: 3 }, returnWindowDays: 14,
  returnShippingPaidBy: "customer" as const, refundDays: 5, lostParcelDays: 14, responseTime: "within 2 days", extra: {},
};
let front: string;
beforeEach(() => {
  resetFakes(); jar.clear(); jar.set("veilcode_owner", "owner-token");
  state.stores.push({ ...state.stores[0], id: other, owner_user_id: randomUUID(), name: "Other" });
  front = seedStorefront(starterSite("Hearth", "catalog")).id;
});
const details = async (overrides: Record<string, unknown> = {}) => saveStoreDetails(STORE_ID, { storefrontId: front, seen: (await loadStoreDetails(STORE_ID, front)).seen, policies, shipping: "supplier", ...overrides });
const product = async (name: string) => { const { id } = await createStore({ name, slug: name.toLowerCase(), storefrontId: front }, STORE_ID); return state.products.find((p) => p.id === id)!; };
const text = (value: unknown) => JSON.stringify(value);

describe("store details", () => {
  it("gives new products the storefront's details, and only promises they keep", async () => {
    await details();
    const lamp = await product("Lamp");
    expect(lamp.policies).toMatchObject({ sellerName: "Hearth Ltd", governingLaw: "England and Wales", returnWindowDays: 14, version: 1 });
    expect(lamp.us_shipping).toBe("supplier");
    expect(text(lamp.page)).not.toMatch(/free (us )?shipping/i);
    expect(text(lamp.page)).toContain("14-day returns");
    expect(text(lamp.page)).not.toContain("30-day");
  });

  it("starts a product with no promises when the storefront has no details", async () => {
    const lamp = await product("Lamp");
    expect(text(lamp.page)).not.toMatch(/free (us )?shipping|day returns/i);
  });

  it("changes every following product at once and leaves a product's own details alone", async () => {
    await details();
    const lamp = await product("Lamp"), mug = await product("Mug"), solo = (await createStore({ name: "Solo", slug: "solo" }, STORE_ID)).id;
    const editor = await loadStoreEditor(mug.id, STORE_ID);
    const draft = toDraft(editor);
    await saveStore(saveRequest({ ...draft, own: ["returnWindowDays", "returnShippingPaidBy", "refundDays"], policies: { ...draft.policies, returnWindowDays: "0" } }, mug.id, mug.revision, [], "draft"), STORE_ID);
    expect(mug.own_details).toEqual(expect.arrayContaining(["returnWindowDays"]));

    const saved = await details({ policies: { ...policies, governingLaw: "Scotland", returnWindowDays: 60 } });
    expect(saved.updated).toBe(2);
    expect(lamp.policies).toMatchObject({ governingLaw: "Scotland", returnWindowDays: 60 });
    expect(mug.policies).toMatchObject({ governingLaw: "Scotland", returnWindowDays: 0 });
    expect(state.products.find((p) => p.id === solo)!.policies).toEqual({});
    expect(saved.products.find((p) => p.id === mug.id)!.own).toContain("returnWindowDays");
    expect(saved.products.find((p) => p.id === lamp.id)!.own).toEqual([]);
  });

  it("returns a product to the storefront's details", async () => {
    await details();
    const mug = await product("Mug");
    const own = toDraft(await loadStoreEditor(mug.id, STORE_ID));
    await saveStore(saveRequest({ ...own, own: ["shipping"], usShipping: "free" }, mug.id, mug.revision, [], "draft"), STORE_ID);
    expect(mug.us_shipping).toBe("free");
    await details({ shipping: "rates" });
    expect(mug.us_shipping).toBe("free");
    await saveStore(saveRequest({ ...toDraft(await loadStoreEditor(mug.id, STORE_ID)), own: [] }, mug.id, mug.revision, [], "draft"), STORE_ID);
    expect(mug).toMatchObject({ us_shipping: "rates", own_details: [] });
  });

  it("ignores a followed value the browser sends changed", async () => {
    await details();
    const mug = await product("Mug"), draft = toDraft(await loadStoreEditor(mug.id, STORE_ID));
    await saveStore(saveRequest({ ...draft, own: [], policies: { ...draft.policies, governingLaw: "Mars" } }, mug.id, mug.revision, [], "draft"), STORE_ID);
    expect(mug.policies).toMatchObject({ governingLaw: "England and Wales" });
  });

  it("takes a storefront's first details from its first finished product", async () => {
    const lamp = await product("Lamp"), draft = toDraft(await loadStoreEditor(lamp.id, STORE_ID));
    await saveStore(saveRequest({ ...draft, policies: { ...draft.policies, sellerName: "Hearth Ltd", governingLaw: "Scotland" } }, lamp.id, lamp.revision, [], "draft"), STORE_ID);
    expect((await loadStoreDetails(STORE_ID, front)).details.policies).toMatchObject({ sellerName: "Hearth Ltd", governingLaw: "Scotland" });
    expect((await product("Mug")).policies).toMatchObject({ sellerName: "Hearth Ltd", version: 1 });
  });

  it("refuses a stale save, incomplete details with live products, and changes to live products from an assistant", async () => {
    const seen = (await loadStoreDetails(STORE_ID, front)).seen;
    await details();
    await expect(details({ seen })).rejects.toMatchObject({ status: 409 });
    const lamp = await product("Lamp"); lamp.status = "published";
    await expect(details({ policies: { ...policies, governingLaw: "" } })).rejects.toMatchObject({ status: 400 });
    const current = await loadStoreDetails(STORE_ID, front);
    await expect(saveStoreDetails(STORE_ID, { storefrontId: front, seen: current.seen, policies: { ...policies, returnWindowDays: 60 }, shipping: "supplier" }, { liveUnchanged: true })).rejects.toThrow(/Lamp/);
    expect(lamp.policies).toMatchObject({ returnWindowDays: 14 });
  });

  it("gives products the merchant ships a delivery option, once", async () => {
    await details({ shipping: "rates", delivery: { amount: 495, minDays: 3, maxDays: 5 } });
    const lamp = await product("Lamp");
    expect(state.shipping_rates.filter((rate) => rate.profile_id === lamp.shipping_profile_id)).toEqual([expect.objectContaining({ amount: 495, min_days: 3, max_days: 5, name: "Standard delivery" })]);
    await details({ shipping: "rates", delivery: { amount: 0, minDays: 3, maxDays: 5 } });
    expect(state.shipping_rates.filter((rate) => rate.profile_id === lamp.shipping_profile_id)).toEqual([expect.objectContaining({ amount: 0, name: "Free delivery" })]);
  });

  it("never reads or saves another merchant's storefront", async () => {
    await expect(loadStoreDetails(other, front)).rejects.toMatchObject({ status: 404 });
    await expect(saveStoreDetails(other, { storefrontId: front, seen: {}, policies, shipping: null })).rejects.toMatchObject({ status: 404 });
    const foreign = seedStorefront(starterSite("Theirs", "catalog"), other).id;
    expect((await readRoute(new Request(`https://delivery.example.com/api/admin/site/details?storefront=${foreign}`))).status).toBe(404);
    const response = await saveRoute(new Request("https://delivery.example.com/api/admin/site/details", { method: "POST", headers: { origin: "https://delivery.example.com", "Content-Type": "application/json" }, body: JSON.stringify({ storefrontId: foreign, seen: {}, policies, shipping: null }) }));
    expect(response.status).toBe(404);
  });
});

describe("the same rules in the browser", () => {
  it("compares and merges like the database", () => {
    const finished = { ...policies, version: 1, updatedAt: "2026-01-01" };
    expect(differingDetails(finished, policies)).toEqual([]);
    expect(differingDetails({ ...finished, processingDays: { max: 3, min: 1 } }, policies)).toEqual([]);
    expect(differingDetails({ ...finished, refundDays: 9 }, policies)).toEqual(["refundDays"]);
    // An unfinished product's form defaults aren't a choice.
    expect(differingDetails({ returnWindowDays: 30, sellerName: "" }, policies)).toEqual([]);
    expect(mergeDetails(finished, policies, [], "2026-12-28")).toEqual(finished);
    expect(mergeDetails(finished, { ...policies, refundDays: 9 }, [], "2026-12-28")).toMatchObject({ refundDays: 9, updatedAt: "2026-12-28" });
  });
  it("claims and flags only what the settings say", () => {
    expect(trueClaims({ returnWindowDays: 0 }, "supplier")).toEqual([]);
    expect(trueClaims({ returnWindowDays: 30 }, "free")).toEqual(["Free US shipping", "30-day returns"]);
    const page = { sections: [{ type: "faq", enabled: true, data: { items: [{ q: "Returns?", a: "30-day returns, always." }, { q: "Post", a: "Free shipping on orders over $50" }, { q: "x", a: "Enjoy free shipping" }] } }] };
    expect(brokenPromises(page, { returnWindowDays: 14 }, "supplier")).toEqual(["30-day returns, always.", "Enjoy free shipping"]);
    expect(brokenPromises(page, { returnWindowDays: 30 }, "free")).toEqual([]);
  });
  it("applies a product's own delivery rule over the account's", () => {
    const account = parseShippingSettings({ usLive: true });
    expect(settingsFor(account, null)).toEqual(account);
    expect(settingsFor(account, "rates").usLive).toBe(false);
    expect(settingsFor(account, "free").usFree).toBe(true);
    const rates = [{ name: "Fast", amount: 900 }, { name: "Slow", amount: 400 }] as never[];
    expect(ruleRates(rates, null)).toBe(rates);
    expect(ruleRates(rates, "free")).toEqual([expect.objectContaining({ amount: 0, name: "Free shipping" })]);
    expect(deliveryOptions({ usLive: false }, "supplier").quoted).toBe(true);
  });
});
