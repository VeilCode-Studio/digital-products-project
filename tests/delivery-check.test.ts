import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedPhysicalStore, seedStorefront, state } from "./fakes";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }) }));

import { POST as storesRoute } from "../app/api/admin/stores/route";
import { POST as siteRoute } from "../app/api/admin/site/route";
import { POST as detailsRoute } from "../app/api/admin/site/details/route";
import { POST as shippingRoute } from "../app/api/admin/settings/shipping/route";
import { saveRequest, toDraft } from "../components/store-editor/draft";
import { currentDelivery, deliveryAnswer } from "../lib/delivery-check";
import { loadStoreEditor } from "../lib/manage-stores";
import { assistantPublishProduct } from "../lib/mcp/storefronts";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import { loadStoreDetails } from "../lib/storefront-details";
import type { CatalogProduct } from "../lib/catalog.types";

const ORIGIN = "https://delivery.example.com";
const post = (route: (req: Request) => Promise<Response>) => async (body: unknown) => {
  const response = await route(new Request(`${ORIGIN}/api`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }));
  return { status: response.status, data: await response.json() };
};
const stores = post(storesRoute), sites = post(siteRoute), details = post(detailsRoute), account = post(shippingRoute);
const PROFILE = "0b8d6d9c-3a59-4d0a-9d0c-6a4f3e0c2f11";
let lamp: CatalogProduct;
const badges = (product = lamp) => (product.page as { sections: { data: { badges?: string[] } }[] }).sections[0].data.badges;
const type = (product: CatalogProduct, ...texts: string[]) => { (product.page as { sections: { data: Record<string, unknown> }[] }).sections[0].data.badges = texts; };
/** The lamp's own rate is whatever the seed says; the badge below states it. */
const rate = () => state.shipping_rates.find((row) => row.profile_id === PROFILE && row.market === "US" && row.active)!;
const said = () => `US shipping $${(rate().amount / 100).toFixed(2)}`;
const fix = (data: { delivery: { productId: string; items: { path: unknown; was: string; now: string }[] }[] }) => ({ corrections: data.delivery.flatMap((ask) => ask.items.map((item) => ({ ...item, productId: ask.productId }))) });
const request = async (change: Record<string, unknown> = {}, status: "published" | "draft" = "published") => ({ ...saveRequest(toDraft(await loadStoreEditor(lamp.id, STORE_ID)), lamp.id, lamp.revision, [], status), acknowledged: true, ...change });

beforeEach(() => {
  resetFakes(); jar.clear(); jar.set("veilcode_owner", "owner-token");
  vi.spyOn(console, "error").mockImplementation(() => {});
  lamp = seedPhysicalStore().product;
  // The editor only saves profiles with real ids.
  state.shipping_profiles.push({ id: PROFILE, store_id: STORE_ID, name: "Standard" } as never);
  for (const row of state.shipping_rates) { row.profile_id = PROFILE; if (row.market === "US") row.amount = 488; }
  lamp.shipping_profile_id = PROFILE;
  type(lamp, said(), "Secure checkout");
});

describe("changing a product's delivery", () => {
  it("shows the old price and saves nothing until the merchant answers", async () => {
    const before = structuredClone(lamp), { status, data } = await stores(await request({ usShipping: "free" }));
    expect(status).toBe(409);
    expect(data).toMatchObject({ error_code: "DELIVERY_TEXT", delivery: [{ productId: lamp.id, price: "free", items: [{ where: "Trust badges", was: "US shipping $4.88", now: "Free US shipping" }] }] });
    expect(lamp).toEqual(before);
  });
  it("saves the corrections they accept, as they changed them", async () => {
    const body = await request({ usShipping: "free" }), { data } = await stores(body), deliveryText = fix(data);
    deliveryText.corrections[0].now = "Delivered free";
    expect((await stores({ ...body, deliveryText })).status).toBe(200);
    expect(lamp.us_shipping).toBe("free");
    expect(badges()).toEqual(["Delivered free", "Secure checkout"]);
  });
  it("leaves the text alone when they keep it", async () => {
    expect((await stores(await request({ usShipping: "free", deliveryText: { corrections: [] } }))).status).toBe(200);
    expect(badges()).toEqual(["US shipping $4.88", "Secure checkout"]);
  });
  it("asks nothing while the text is true, and asks a draft once, not on every save", async () => {
    expect((await stores(await request())).status).toBe(200);
    lamp.us_shipping = "free";
    expect((await stores(await request({}, "draft"))).status).toBe(200);
    expect((await stores(await request())).status).toBe(409);
  });
  it("asks about other products on the same delivery option, and corrects them too", async () => {
    const other = { ...structuredClone(lamp), id: randomUUID(), slug: "other", name: "Other" };
    state.products.push(other);
    const profiles = [{ id: PROFILE, name: "Standard", rates: [{ ...rate(), amount: 700 }] }];
    const { data } = await stores(await request({ profiles }));
    expect(data.delivery.map((ask: { name: string; price: string }) => [ask.name, ask.price])).toEqual([[lamp.name, "$7"], ["Other", "$7"]]);
  });
});

describe("the other ways delivery changes", () => {
  let front: ReturnType<typeof seedStorefront>;
  beforeEach(() => { front = seedStorefront({ ...starterSite("Hearth", "catalog"), productIds: [lamp.id] }); });

  it("checks before a storefront is published, and corrects the products once it is", async () => {
    lamp.us_shipping = "free";
    const body = { action: "publish", storefrontId: front.id, revision: front.revision, site: front.site_draft, acknowledged: true }, first = await sites(body);
    expect(first).toMatchObject({ status: 409, data: { error_code: "DELIVERY_TEXT" } });
    expect(badges()![0]).toBe("US shipping $4.88");
    const revision = lamp.revision, saved = await sites({ ...body, deliveryText: fix(first.data) });
    expect(saved.data.error).toBeUndefined();
    expect(badges()).toEqual(["Free US shipping", "Secure checkout"]);
    expect(lamp.revision).toBeGreaterThan(revision);
  });
  it("saves a draft storefront without asking", async () => {
    lamp.us_shipping = "free";
    expect((await sites({ action: "save", storefrontId: front.id, revision: front.revision, site: front.site_draft })).status).toBe(200);
  });
  it("asks when the storefront's details change it, and lists what's left", async () => {
    const now = await loadStoreDetails(STORE_ID, front.id), body = { storefrontId: front.id, seen: now.seen, policies: lamp.policies, shipping: "free" };
    const first = await details(body);
    expect(first).toMatchObject({ status: 409, data: { error_code: "DELIVERY_TEXT" } });
    const kept = await details({ ...body, deliveryText: { corrections: [] } });
    expect(kept.data.products[0].promises).toEqual(["US shipping $4.88"]);
    const next = await details({ ...body, seen: kept.data.seen, deliveryText: fix(first.data) });
    expect(next.data.products[0].promises).toEqual([]);
    expect(badges()![0]).toBe("Free US shipping");
  });
  it("asks when the account's own setting changes it", async () => {
    state.product_variants.forEach((variant) => { variant.supplier_sku = "printful:1"; });
    expect(await account({ usLive: true, countries: {} })).toMatchObject({ status: 409, data: { delivery: [{ price: "the supplier's live price", items: [{ now: "" }] }] } });
    expect((await account({ usLive: false, countries: {} })).status).toBe(200);
  });
  it("refuses a correction that doesn't fit, before anything changes", async () => {
    lamp.us_shipping = "free";
    const body = { action: "publish", storefrontId: front.id, revision: front.revision, site: front.site_draft, acknowledged: true }, deliveryText = fix((await sites(body)).data);
    deliveryText.corrections[0].now = "x".repeat(60);
    expect((await sites({ ...body, deliveryText })).status).toBe(400);
    expect(badges()![0]).toBe("US shipping $4.88");
  });
});

it("tells an assistant to ask the merchant, and never writes without the answer", async () => {
  lamp.us_shipping = "free"; lamp.status = "draft";
  await expect(assistantPublishProduct(STORE_ID, lamp.id, lamp.revision, lamp.name, true)).rejects.toThrow(/Free US shipping.*|delivery_text/);
  expect(badges()![0]).toBe("US shipping $4.88");
  expect(lamp.status).toBe("draft");
  await assistantPublishProduct(STORE_ID, lamp.id, lamp.revision, lamp.name, true, "correct");
  expect(badges()![0]).toBe("Free US shipping");
  expect(deliveryAnswer("anything")).toBeNull();
});

it("never reads or changes another merchant's products", async () => {
  const theirs = { ...structuredClone(lamp), id: randomUUID(), store_id: randomUUID(), us_shipping: "free" as const };
  state.products.push(theirs); lamp.us_shipping = "free";
  expect((await currentDelivery(STORE_ID)).map((ask) => ask.productId)).toEqual([lamp.id]);
  const body = await request(), { data } = await stores(body), deliveryText = fix(data);
  deliveryText.corrections.push({ ...deliveryText.corrections[0], productId: theirs.id });
  await stores({ ...body, deliveryText });
  expect(badges(theirs)![0]).toBe("US shipping $4.88");
});
