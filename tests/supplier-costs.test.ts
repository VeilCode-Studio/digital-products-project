import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OWNER_ID, resetFakes, seedPhysicalStore, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import type { CjVariant } from "../lib/cj-options";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }) }));
const cj = vi.hoisted(() => ({ variants: [] as unknown[], quotes: vi.fn(), details: vi.fn() }));
vi.mock("../lib/cj", async (original) => ({
  ...(await original<typeof import("../lib/cj")>()),
  cjConfigured: () => true,
  cjProductDetails: async (pid: string) => { cj.details(pid); return { pid, name: "Dress", url: "", image: null, category: null, materials: [], packaging: [], hsCode: null, optionNames: ["Color"], variants: cj.variants }; },
  cjShippingQuotes: async (...args: unknown[]) => cj.quotes(...args),
  cjVariantPrices: async () => (cj.variants as CjVariant[]).map(({ vid, sku, cost, stock }) => ({ vid, sku, cost, stock })),
}));
const printful = vi.hoisted(() => ({ rate: vi.fn() }));
vi.mock("../lib/printful", async (original) => ({ ...(await original<typeof import("../lib/printful")>()), printfulShippingRate: (...args: unknown[]) => printful.rate(...args) }));
import { POST } from "../app/api/admin/suppliers/route";
import { GET as cron } from "../app/api/cron/supplier-shipping/route";
import { recordSupplierCosts, refreshSupplierShipping } from "../lib/supplier-costs";
import { checkCjPrices, listMarginRows } from "../lib/margins";

const ORIGIN = "https://delivery.example.com", OTHER = "5e46ab45-1909-4087-81f2-1004d7c46689";
const ask = async (body: unknown) => { const response = await POST(new Request(`${ORIGIN}/api/admin/suppliers`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) })); return { status: response.status, body: await response.json() }; };
const option = (vid: string, extra: Partial<CjVariant> = {}): CjVariant => ({ vid, sku: `SKU-${vid}`, label: vid, options: { Color: vid }, image: null, cost: 500, weight: 300, size: [1, 1, 1], stock: 9, usStock: 0, parcel: "same", ...extra });
let pid = "";

/** The signed-in owner runs a different workspace from PodStore's own. */
beforeEach(() => {
  resetFakes(); jar.clear(); jar.set("veilcode_owner", "owner-token");
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.stores.push({ ...state.stores[0], id: OTHER, name: "Another merchant", shipping_settings: { usLive: true, countries: { CA: { free: true } } } } as (typeof state.stores)[number]);
  state.stores[0].owner_user_id = null as never; state.stores[1].owner_user_id = OWNER_ID;
  seedPhysicalStore();
  for (const row of [...state.products, ...state.product_variants]) (row as { store_id: string }).store_id = OTHER;
  pid = randomUUID();
  state.product_variants.forEach((v, i) => Object.assign(v, { supplier_url: `https://cjdropshipping.com/product/dress-p-${pid}.html`, supplier_sku: ["SKU-black", "SKU-white"][i], unit_cost: null, supplier_shipping: null }));
  cj.variants = [option("black"), option("white", { cost: 700 })];
  cj.details.mockClear(); cj.quotes.mockReset().mockResolvedValue([{ name: "Post", cost: 800, minDays: 4, maxDays: 8 }]);
});

describe("the daily shipping refresh", () => {
  it("runs only for the scheduler", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    const call = (auth?: string) => cron(new Request(`${ORIGIN}/api/cron/supplier-shipping`, { headers: auth ? { authorization: auth } : {} }));
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    expect(await (await call("Bearer s3cret")).json()).toEqual({ ok: true, products: 1, changed: 2, failed: 0, remaining: 0 });
    vi.unstubAllEnvs();
  });
  it("updates shipping from CJ and Printful, and never a cost or a price", async () => {
    const [black, white] = state.product_variants, prices = [black.price_amount, white.price_amount];
    Object.assign(black, { unit_cost: 450, supplier_shipping: 700, cost_source: "cj" });
    Object.assign(white, { supplier_url: null, supplier_sku: "printful:1320", unit_cost: 695, supplier_shipping: null, cost_source: "printful" });
    printful.rate.mockReset().mockResolvedValue({ amount: 669 });
    expect(await refreshSupplierShipping()).toMatchObject({ products: 1, changed: 2, failed: 0 });
    expect(black).toMatchObject({ unit_cost: 450, supplier_shipping: 800, cost_source: "cj" });
    expect(white).toMatchObject({ unit_cost: 695, supplier_shipping: 669, cost_source: "printful" });
    expect([black.price_amount, white.price_amount]).toEqual(prices);
    expect(await refreshSupplierShipping()).toMatchObject({ changed: 0, failed: 0 });
  });
  it("keeps a typed figure unless buyers pay the live price", async () => {
    const [black] = state.product_variants;
    Object.assign(black, { supplier_shipping: 123, cost_source: "manual" });
    const store = state.stores.find((row) => row.id === OTHER)!;
    store.shipping_settings = {};
    await refreshSupplierShipping();
    expect(black.supplier_shipping).toBe(123);
    store.shipping_settings = { usLive: true };
    await refreshSupplierShipping();
    expect(black.supplier_shipping).toBe(800);
  });
  it("keeps the last figure when a supplier doesn't answer, and leaves drafts alone", async () => {
    const [black, white] = state.product_variants;
    Object.assign(black, { supplier_shipping: 700 }); Object.assign(white, { supplier_sku: "printful:1320", supplier_url: null, supplier_shipping: 600 });
    cj.quotes.mockRejectedValue(new Error("down")); printful.rate.mockReset().mockRejectedValue(new Error("down"));
    expect(await refreshSupplierShipping()).toMatchObject({ changed: 0, failed: 2 });
    expect([black.supplier_shipping, white.supplier_shipping]).toEqual([700, 600]);
    state.products[0].status = "draft";
    expect(await refreshSupplierShipping()).toEqual({ products: 0, changed: 0, failed: 0, remaining: 0 });
  });
  it("says how many products it had no time for", async () => {
    expect(await refreshSupplierShipping(-1)).toEqual({ products: 0, changed: 0, failed: 0, remaining: 1 });
  });
});

describe("supplier details for any workspace", () => {
  it("gives another merchant CJ's options and prices delivery with that merchant's own settings", async () => {
    const found = await ask({ action: "cj-product", url: `https://cjdropshipping.com/product/dress-p-${pid}.html` });
    expect(found.status).toBe(200);
    expect(found.body.product.variants).toHaveLength(2);
    expect((await ask({ action: "cj-product", url: "https://evil.example/a-p-1.html" })).status).toBe(400);
    const us = await ask({ action: "cj-shipping", pid, country: "US", vids: ["black", "white"] });
    expect(us.body).toMatchObject({ paidBy: "buyer", quotes: { black: { amount: 800, from: "CN" }, white: { amount: 800 } } });
    // Both pack alike, so CJ was asked once.
    expect(cj.quotes).toHaveBeenCalledTimes(1);
    expect((await ask({ action: "cj-shipping", pid, country: "CA", vids: ["black"] })).body.paidBy).toBe("store");
    expect((await ask({ action: "cj-shipping", pid, country: "FR", vids: ["black"] })).status).toBe(400);
    jar.clear();
    expect((await ask({ action: "cj-product", url: "x" })).status).toBe(401);
  });
  it("quotes from the US warehouse when CJ holds the option there, else from China", async () => {
    cj.variants = [option("black", { usStock: 5 })];
    cj.quotes.mockImplementation(async (from: string) => from === "US" ? [] : [{ name: "Post", cost: 900, minDays: null, maxDays: null }]);
    expect((await ask({ action: "cj-shipping", pid, country: "US", vids: ["black"] })).body.quotes.black).toMatchObject({ amount: 900, from: "CN" });
    expect(cj.quotes.mock.calls.map(([from]) => from)).toEqual(["US", "CN"]);
  });
  it("fills in missing costs, leaves typed ones alone, and replaces only when asked or re-matched", async () => {
    const [black, white] = state.product_variants, productId = black.product_id;
    white.unit_cost = 1234; white.cost_source = "manual";
    expect((await ask({ action: "record-costs", productId })).body).toEqual({ updated: 2, unmatched: 0, remaining: 0, costs: expect.any(Array) });
    expect(black).toMatchObject({ unit_cost: 500, supplier_shipping: 800, cost_source: "cj" });
    expect(white).toMatchObject({ unit_cost: 1234, supplier_shipping: 800, cost_source: "manual" });
    expect((await ask({ action: "record-costs", productId, changed: [white.id] })).body.updated).toBe(1);
    expect(white).toMatchObject({ unit_cost: 700, cost_source: "cj" });
    black.supplier_sku = "confirm before launch";
    expect((await ask({ action: "record-costs", productId, mode: "replace" })).body).toEqual({ updated: 1, unmatched: 1, remaining: 0, costs: expect.any(Array) });
    // Buyers pay the live price in this workspace, so shipping isn't taken off the margin.
    const row = (await listMarginRows(Date.now(), OTHER)).find((entry) => entry.variantId === white.id)!;
    expect(row.delivery.paidBy).toBe("buyer");
    expect(row.profit).toBe(row.price - 700 - (Math.round((row.price + 800) * 0.029) + 30));
  });
  it("refreshes everything but the owner's own figures", async () => {
    const [black, white] = state.product_variants, productId = black.product_id;
    Object.assign(black, { unit_cost: 450, supplier_shipping: 700, cost_source: "cj" }); Object.assign(white, { unit_cost: 1234, supplier_shipping: 600, cost_source: "order" });
    expect((await ask({ action: "record-costs", productId, mode: "refresh" })).body).toEqual({ updated: 2, unmatched: 0, remaining: 0, kept: 1, costs: expect.any(Array) });
    expect(black).toMatchObject({ unit_cost: 500, supplier_shipping: 800, cost_source: "cj" });
    expect(white).toMatchObject({ unit_cost: 1234, supplier_shipping: 800, cost_source: "order" });
    // Typed shipping stays too, where buyers don't pay the live price.
    state.stores.find((row) => row.id === OTHER)!.shipping_settings = {};
    Object.assign(white, { supplier_shipping: 600, cost_source: "manual" });
    expect((await ask({ action: "record-costs", productId, mode: "refresh" })).body).toMatchObject({ updated: 1, kept: 1 });
    expect(white).toMatchObject({ unit_cost: 1234, supplier_shipping: 600, cost_source: "manual" });
  });
  it("carries on from where it ran out of time", async () => {
    const [black, white] = state.product_variants, productId = black.product_id;
    expect(await recordSupplierCosts(OTHER, productId, "replace", [], -1)).toEqual({ updated: 0, unmatched: 0, remaining: 2, next: 0 });
    expect((await ask({ action: "record-costs", productId, mode: "replace", start: 1 })).body).toEqual({ updated: 1, unmatched: 0, remaining: 0, costs: expect.any(Array) });
    expect([black.unit_cost, white.unit_cost].filter((cost) => cost !== null)).toHaveLength(1);
  });
  it("never touches another workspace's product", async () => {
    for (const row of [...state.products, ...state.product_variants]) (row as { store_id: string }).store_id = STORE_ID;
    expect((await ask({ action: "record-costs", productId: state.products[0].id })).status).toBe(404);
    expect(state.product_variants[0].unit_cost).toBeNull();
  });
  it("includes every workspace in the daily CJ check", async () => {
    expect(await checkCjPrices()).toEqual({ checked: 2, alerts: 2 });
    expect(state.product_variants[0].supplier_alert).toBe("CJ has only 9 left.");
  });
});
