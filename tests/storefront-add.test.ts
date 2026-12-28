import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedStorefront, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import { plainText } from "../lib/cj";
import { createStore, loadStoreEditor } from "../lib/manage-stores";
import { createResearch, listResearch } from "../lib/research";
import { shopState } from "../lib/shop-state";
import { addChoices, addCjProduct, addIdea, moveToStorefront } from "../lib/storefront-add";
import { loadStoreDetails, saveStoreDetails } from "../lib/storefront-details";

const other = "5e46ab45-1909-4087-81f2-1004d7c46689";
const url = "https://cjdropshipping.com/product/linen-shirt-p-LS-1.html";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const policies = {
  sellerName: "Hearth Ltd", sellerAddress: "", governingLaw: "Scotland", processingDays: { min: 1, max: 3 }, returnWindowDays: 14,
  returnShippingPaidBy: "customer", refundDays: 5, lostParcelDays: 14, responseTime: "within 2 days", extra: {},
};
// CJ allows about one lookup a second, and the app keeps to it.
vi.setConfig({ testTimeout: 15_000 });
let front: string, freight: unknown[];
const manyPhotos = Array.from({ length: 16 }, (_, i) => `https://cf.cjdropshipping.com/p${i}.png`);
beforeEach(() => {
  resetFakes();
  vi.stubEnv("CJ_API_KEY", "CJ123@api@key");
  state.stores.push({ ...state.stores[0], id: other, owner_user_id: randomUUID(), name: "Other" });
  front = seedStorefront(starterSite("Hearth", "catalog"), STORE_ID, false).id;
  freight = [{ logisticName: "CJPacket", logisticPrice: 6.49, logisticAging: "7-12" }];
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const data = (value: unknown) => Response.json({ code: 200, result: true, data: value });
    if (input.endsWith("/authentication/getAccessToken")) return data({ accessToken: "tok-1", accessTokenExpiryDate: "2099-05-12T07:11:03+08:00" });
    if (input.includes("/product/query")) return data({
      pid: input.includes("LS-2") ? "LS-2" : "LS-1", productNameEn: "Linen Shirt Women Loose", bigImage: "https://cf.cjdropshipping.com/a.png", productImageSet: input.includes("LS-2") ? manyPhotos : ["https://cf.cjdropshipping.com/a.png", "https://cf.cjdropshipping.com/b.png"],
      description: "<p>Soft linen.&nbsp;Loose&#39;s fit</p><p>Free shipping on all orders!</p><p>Color: White, Khaki, Red</p><p>Sleeve: long</p>", productKeyEn: "Color-Size", productKeyEnSet: ["Size", "Color"], materialNameEnSet: ["Linen"],
      variants: ["White-S", "White-M", "Khaki-S", "Khaki-M"].map((key, i) => ({ vid: input.includes("LS-2") ? `w${i}` : `v${i}`, variantSku: `SKU${i}`, variantKey: key, variantSellPrice: 8 + i, variantImage: `https://cf.cjdropshipping.com/${key.split("-")[0]}.png`, variantWeight: 200, variantLength: 10, variantWidth: 10, variantHeight: 5 })),
    });
    if (input.includes("getInventoryByPid")) return data({ variantInventories: [40, 5, 0, 12].map((n, i) => ({ vid: input.includes("LS-2") ? `w${i}` : `v${i}`, inventory: [{ countryCode: "CN", totalInventory: n }] })) });
    if (input.includes("freightCalculate")) return data(freight);
    if (input.endsWith(".png")) return new Response(png, { headers: { "content-type": "image/png" } });
    throw new Error(`Unexpected ${input}`);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const settle = async (shipping = "supplier") => saveStoreDetails(STORE_ID, { storefrontId: front, seen: (await loadStoreDetails(STORE_ID, front)).seen, policies, shipping });
const picks = [{ vid: "v0", price: 3900 }, { vid: "v1", price: 3900 }, { vid: "v3", price: 4200 }];
const add = (over: Record<string, unknown> = {}, storeId = STORE_ID) => addCjProduct(storeId, { storefrontId: front, url, name: "The Linen Shirt", picks, ...over });

describe("adding a CJ product to a storefront", () => {
  it("makes one complete draft in the storefront, never a single-product store", async () => {
    await settle();
    const result = await add();
    const product = state.products.find((p) => p.id === result.productId)!;
    expect(product).toMatchObject({ storefront_id: front, status: "draft", slug: "the-linen-shirt", us_shipping: "supplier", own_details: [], policies: { sellerName: "Hearth Ltd", governingLaw: "Scotland" } });
    expect(state.products.filter((p) => !p.storefront_id && p.slug.startsWith("the-linen"))).toHaveLength(0);
    const variants = state.product_variants.filter((v) => v.product_id === product.id);
    expect(variants.map((v) => [v.options, v.supplier_sku, v.supplier_url, v.price_amount, v.stock, v.unit_cost, v.supplier_shipping])).toEqual([
      [{ Color: "White", Size: "S" }, "SKU0", expect.stringContaining("LS-1"), 3900, 40, 800, 649],
      [{ Color: "White", Size: "M" }, "SKU1", expect.stringContaining("LS-1"), 3900, 5, 900, 649],
      [{ Color: "Khaki", Size: "M" }, "SKU3", expect.stringContaining("LS-1"), 4200, 12, 1100, 649],
    ]);
    expect(state.shipping_rates.find((r) => r.profile_id === product.shipping_profile_id)).toMatchObject({ market: "US", amount: 649, min_days: 7, max_days: 12, name: "Standard delivery" });
    const hero = (product.page as { sections: { type: string; data: { media: { forOption?: unknown }[] } }[] }).sections.find((s) => s.type === "hero")!;
    expect(hero.data.media).toHaveLength(4);
    expect(hero.data.media.at(-1)!.forOption).toEqual({ name: "Color", value: "Khaki" });
    const page = JSON.stringify(product.page);
    expect(page).toContain("Soft linen.");
    // Supplier facts go in the details table; its list of colors would name one this store doesn't sell.
    expect(page).toContain('"rows":[{"label":"Material","value":"Linen"},{"label":"Sleeve","value":"long"}]');
    expect(page).not.toContain("Khaki, Red");
    expect(page).not.toMatch(/free (us )?shipping/i);
    expect(result).toMatchObject({ photos: 4, photosMissed: 0, remaining: 0, missing: [] });
  });

  it("follows a free-delivery store, and says what's missing without inventing it", async () => {
    await settle("free");
    const free = await add();
    expect(state.shipping_rates.find((r) => r.profile_id === state.products.find((p) => p.id === free.productId)!.shipping_profile_id)).toMatchObject({ amount: 0, name: "Free delivery", min_days: 7 });
    // CJ quotes a price but no time: no delivery promise is made up.
    freight = [{ logisticName: "CJPacket", logisticPrice: 6.49 }];
    const second = await add({ url: url.replace("LS-1", "LS-2"), images: manyPhotos, picks: picks.map((pick) => ({ ...pick, vid: pick.vid.replace("v", "w") })) });
    expect(state.products.find((p) => p.id === second.productId)!.slug).toBe("the-linen-shirt-2");
    expect(state.products.find((p) => p.id === second.productId)!.shipping_profile_id).toBeNull();
    expect(second.missing.join()).toContain("delivery time");
    // A page holds 12 photos; the rest stay on their options.
    expect(second.photos).toBe(12);
    expect(state.product_variants.filter((v) => v.product_id === second.productId).every((v) => v.image_path)).toBe(true);
  });

  it("refuses sold-out options, a second copy, and another merchant's storefront", async () => {
    await expect(add({ picks: [{ vid: "v2", price: 3900 }] })).rejects.toMatchObject({ status: 409 });
    await expect(add({ picks: [{ vid: "v0", price: 10 }] })).rejects.toMatchObject({ status: 400 });
    const before = state.products.length;
    await expect(add({}, other)).rejects.toMatchObject({ status: 404 });
    expect(state.products).toHaveLength(before);
    await add();
    await expect(add()).rejects.toMatchObject({ status: 409, message: expect.stringContaining("already has this product") });
    expect((await addChoices(STORE_ID, { url })).targets.find((t) => t.id === front)!.existing?.name).toBe("The Linen Shirt");
  });

  it("links the idea, which then follows the product", async () => {
    const idea = await createResearch({ title: "Linen", supplier: { source: "cj", id: "LS-1", name: "Shirt", url, cost: 800, shipping: 649 } }, STORE_ID);
    await expect(add({ ideaId: idea.id, storefrontId: front }, other)).rejects.toMatchObject({ status: 404 });
    expect((await addChoices(STORE_ID, { ideaId: idea.id })).product?.pid).toBe("LS-1");
    const { productId } = await add({ ideaId: idea.id });
    const card = async () => (await listResearch(STORE_ID)).find((row) => row.id === idea.id)!;
    expect(await card()).toMatchObject({ store_product_id: productId, stage: "testing", store: { state: "draft", storefront_name: "Hearth", storefront_id: front } });
    await expect(add({ ideaId: idea.id, again: true })).rejects.toMatchObject({ status: 409 });
    state.products.find((p) => p.id === productId)!.status = "published";
    expect(await card()).toMatchObject({ stage: "testing", store: { state: "storefront_off" } });
    const row = state.storefronts.find((s) => s.id === front)!;
    row.site_published = structuredClone(row.site_draft);
    expect(await card()).toMatchObject({ stage: "live", store: { state: "live" } });
  });

  it("starts an idea from elsewhere with its own price and supplier", async () => {
    const idea = await createResearch({ title: "Clay Lamp", target_price: 5900, supplier: { source: "manual", name: "Potter", cost: 1500, shipping: 700 } }, STORE_ID);
    const { productId } = await addIdea(STORE_ID, { ideaId: idea.id, storefrontId: front });
    expect(state.products.find((p) => p.id === productId)).toMatchObject({ storefront_id: front, name: "Clay Lamp", status: "draft" });
    expect(state.product_variants.find((v) => v.product_id === productId)).toMatchObject({ price_amount: 5900, unit_cost: 1500, supplier_shipping: 700, cost_source: "manual" });
    const digital = await createResearch({ title: "Planner", kind: "digital", target_price: 900 }, STORE_ID);
    const made = await addIdea(STORE_ID, { ideaId: digital.id, storefrontId: front });
    expect(state.products.find((p) => p.id === made.productId)).toMatchObject({ storefront_id: front, kind: "digital", price_amount: 900 });
  });
});

describe("moving a draft single-product store", () => {
  it("keeps its content, leaves no copy, and won't move a live one or someone else's", async () => {
    await settle();
    const { id } = await createStore({ name: "Solo", slug: "solo" }, STORE_ID);
    const page = JSON.stringify((await loadStoreEditor(id, STORE_ID)).product.page), count = state.products.length;
    await expect(moveToStorefront(other, { productId: id, storefrontId: front })).rejects.toMatchObject({ status: 404 });
    await moveToStorefront(STORE_ID, { productId: id, storefrontId: front });
    const moved = state.products.find((p) => p.id === id)!;
    expect(moved).toMatchObject({ storefront_id: front, slug: "solo", policies: { governingLaw: "Scotland" } });
    expect(JSON.stringify((await loadStoreEditor(id, STORE_ID)).product.page)).toBe(page);
    expect(state.products).toHaveLength(count);
    expect(state.storefronts.find((s) => s.id === front)!.site_draft!.productIds).toContain(id);
    const live = (await createStore({ name: "Live", slug: "live" }, STORE_ID)).id;
    state.products.find((p) => p.id === live)!.status = "published";
    await expect(moveToStorefront(STORE_ID, { productId: live, storefrontId: front })).rejects.toMatchObject({ status: 409 });
  });
});

describe("what shoppers can open", () => {
  const site = { productIds: ["a"], mode: "catalog" as const, heroProductId: null };
  const product = { id: "a", status: "published", storefront_id: "s" };
  it("only calls a product live when its published storefront shows it", () => {
    expect(shopState({ ...product, status: "draft" }, null)).toBe("draft");
    expect(shopState({ ...product, storefront_id: null }, null)).toBe("live");
    expect(shopState(product, { site_draft: site, site_published: null })).toBe("storefront_off");
    expect(shopState(product, { site_draft: site, site_published: { ...site, productIds: [] } })).toBe("storefront_update");
    expect(shopState(product, { site_draft: { ...site, productIds: [] }, site_published: null })).toBe("not_listed");
    expect(shopState(product, { site_draft: site, site_published: site })).toBe("live");
    const solo = { ...site, mode: "spotlight" as const, heroProductId: "b" };
    expect(shopState(product, { site_draft: solo, site_published: solo })).toBe("not_hero");
  });
  it("reads CJ's HTML as plain words", () => {
    expect(plainText("<div>Size &amp; fit<br/>One&nbsp;size</div><script>x()</script><img src=x>")).toBe("Size & fit\nOne size");
  });
});
