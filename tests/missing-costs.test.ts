import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedPhysicalStore, seedStorefront, state } from "./fakes";
import type { CjProductDetails, CjVariant } from "../lib/cj-options";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }) }));
const cj = vi.hoisted(() => ({ variants: [] as unknown[] }));
vi.mock("../lib/cj", async (original) => ({
  ...(await original<typeof import("../lib/cj")>()),
  cjConfigured: () => true,
  cjProductDetails: async (pid: string) => ({ pid, name: "Lamp", url: "", image: null, category: null, materials: [], packaging: [], hsCode: null, optionNames: ["Color"], variants: cj.variants }),
  cjShippingQuotes: async () => [{ name: "Post", cost: 800, minDays: 4, maxDays: 8 }],
}));

import { POST as storesRoute } from "../app/api/admin/stores/route";
import { POST as marginsRoute } from "../app/api/admin/margins/route";
import { POST as suppliersRoute } from "../app/api/admin/suppliers/route";
import { duplicateStore, loadStoreEditor } from "../lib/manage-stores";
import { editableStore, saveStoreDraft } from "../lib/mcp/stores";
import { assistantPublishProduct } from "../lib/mcp/storefronts";
import { profitCheck } from "../lib/profit-check";
import { uncostedWarning, type UncostedProduct } from "../lib/profit-shared";
import { keepLine } from "../lib/unit-margin";
import { parseVariants } from "../lib/store-input";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import { uncostedInEditor, uncostedInStorefront } from "../lib/uncosted";
import { applyCjOptions } from "../components/store-editor/cj-draft";
import { regenerateVariants, restoredDraft, saveRequest, settleSaved, toDraft, typedCost, variantInputs, withGivenCosts, withSavedCosts, type Draft } from "../components/store-editor/draft";
import { badCosts, costEntries } from "../components/cost-fields";

const ORIGIN = "https://delivery.example.com", OTHER = "5e46ab45-1909-4087-81f2-1004d7c46689";
const json = (route: (req: Request) => Promise<Response>, path: string) => async (body: unknown) => {
  const response = await route(new Request(`${ORIGIN}${path}`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }));
  return { status: response.status, data: await response.json() };
};
const stores = json(storesRoute, "/api/admin/stores"), margins = json(marginsRoute, "/api/admin/margins"), suppliers = json(suppliersRoute, "/api/admin/suppliers");
const lampUrl = () => `https://cjdropshipping.com/product/lamp-p-${randomUUID()}.html`;
const option = (color: string, cost = 500): CjVariant => ({ vid: `vid-${color}`, sku: `SKU-${color}`, label: color, options: { Color: color }, image: null, cost, weight: 300, size: [1, 1, 1], stock: 9, usStock: 0, parcel: "same" });

/** A draft lamp with real ids, whose costs aren't known. */
function lamp() {
  const { product } = seedPhysicalStore();
  product.status = "draft";
  state.product_variants.forEach((variant) => Object.assign(variant, { id: randomUUID(), unit_cost: null, supplier_shipping: null, cost_source: null }));
  const profile = randomUUID();
  state.shipping_profiles.push({ id: profile, store_id: STORE_ID, name: "Standard US", created_at: "" });
  product.shipping_profile_id = profile; state.shipping_rates.forEach((rate) => { Object.assign(rate, { id: randomUUID(), profile_id: profile }); });
  return { product, variants: () => state.product_variants.filter((variant) => variant.product_id === product.id) };
}
/** What the editor would send now, without its shared shipping profiles. */
const request = async (id: string, change: (draft: Draft) => Draft = (draft) => draft, status: "draft" | "published" = "draft") => {
  const data = await loadStoreEditor(id, STORE_ID);
  return { ...saveRequest({ ...change(toDraft(data)), status }, id, data.product.revision, [], status), profiles: [] };
};
const cost = (text: string, shipping = "") => (draft: Draft): Draft => ({ ...draft, variants: draft.variants.map((variant) => ({ ...variant, cost: text, shipping })) });

beforeEach(() => {
  resetFakes(); jar.clear(); jar.set("veilcode_owner", "owner-token");
  vi.spyOn(console, "error").mockImplementation(() => {});
  cj.variants = [option("Black"), option("White", 700)];
});

describe("a cost typed in the product editor", () => {
  it("is saved with the product, and shown again", async () => {
    const { product, variants } = lamp();
    expect((await stores(await request(product.id, cost("12.50", "4.2")))).status).toBe(200);
    for (const row of variants()) expect(row).toMatchObject({ unit_cost: 1250, supplier_shipping: 420, cost_source: "manual" });
    expect((await loadStoreEditor(product.id, STORE_ID)).variants[0]).toMatchObject({ unit_cost: 1250, unit_cost_seen: 1250, cost_source: "manual" });
  });

  it("never overwrites a supplier's price that arrived meanwhile, and leaves its name alone", async () => {
    const { product, variants } = lamp(), stale = await request(product.id);
    for (const row of variants()) Object.assign(row, { unit_cost: 700, supplier_shipping: 300, cost_source: "cj" });
    expect((await stores(stale)).status).toBe(200);
    for (const row of variants()) expect(row).toMatchObject({ unit_cost: 700, supplier_shipping: 300, cost_source: "cj" });
  });

  it("can be nothing, or emptied again, and refuses what isn't an amount", async () => {
    const { product, variants } = lamp();
    await stores(await request(product.id, cost("0", "0")));
    expect(variants()[0]).toMatchObject({ unit_cost: 0, supplier_shipping: 0 });
    await stores(await request(product.id, cost("", "")));
    expect(variants()[0]).toMatchObject({ unit_cost: null, supplier_shipping: null, cost_source: null });
    const base = { id: randomUUID(), options: {}, price_amount: 4900, active: true };
    for (const unit_cost of [-1, 1.5, "12", 10_000_001]) expect(() => parseVariants([{ ...base, unit_cost }], STORE_ID, "x")).toThrow(/your cost must be an amount/);
    expect(parseVariants([base], STORE_ID, "x")[0]).not.toHaveProperty("unit_cost");
  });

  it("goes with a new colour, but not with one whose supplier prices it separately", async () => {
    const { product } = lamp(), draft = cost("12")(toDraft(await loadStoreEditor(product.id, STORE_ID)));
    const [name] = Object.keys(draft.variants[0].options), more = [{ name, values: [...draft.options[0].values, "Green"] }];
    expect(regenerateVariants(more, draft.variants).at(-1)).toMatchObject({ options: { [name]: "Green" }, cost: "12", costSeen: null });
    const linked = draft.variants.map((variant) => ({ ...variant, supplierUrl: lampUrl() }));
    expect(regenerateVariants(more, linked).at(-1)).toMatchObject({ cost: "", supplierSku: "" });
  });

  it("is dropped when the option becomes a different CJ item, and kept when it's the same one", async () => {
    const { product } = lamp(), draft = cost("12")(toDraft(await loadStoreEditor(product.id, STORE_ID))), all = cj.variants as CjProductDetails["variants"], url = lampUrl();
    const matched = applyCjOptions(draft, all, all, url);
    expect(matched.variants.map((variant) => variant.cost)).toEqual(["", ""]);
    const typed = cost("9")(matched);
    expect(applyCjOptions(typed, all, all, url).variants.map((variant) => variant.cost)).toEqual(["9", "9"]);
    expect(typed.variants.every(typedCost)).toBe(true);
  });

  it("keeps what is typed while a save or CJ's answer comes back", async () => {
    const { product } = lamp(), first = toDraft(await loadStoreEditor(product.id, STORE_ID)), sent = cost("12")(first), id = sent.variants[0].id;
    // Changed while saving: the next save still sends it.
    const after = settleSaved(cost("13")(sent), sent);
    expect(variantInputs(after)[0]).toMatchObject({ unit_cost: 1300, unit_cost_seen: 1200 });
    const answer = [{ id, unit_cost: 700, supplier_shipping: 300, cost_source: "cj" as const }];
    expect(withSavedCosts(first, answer).variants[0]).toMatchObject({ cost: "7", costSeen: 700, shipping: "3", costSource: "cj" });
    expect(withSavedCosts(after, answer).variants[0]).toMatchObject({ cost: "13", costSeen: 700, shipping: "3" });
    expect(settleSaved(sent, sent, false).variants[0].costSeen).toBeNull();
  });

  it("restores a draft kept before costs could be typed, without wiping the saved ones", async () => {
    const { product, variants } = lamp();
    for (const row of variants()) Object.assign(row, { unit_cost: 700, cost_source: "manual" });
    const baseline = toDraft(await loadStoreEditor(product.id, STORE_ID));
    const old = JSON.parse(JSON.stringify({ ...baseline, variants: baseline.variants.map((variant) => ({ ...variant, cost: undefined, costSeen: undefined, shipping: undefined, shippingSeen: undefined, costSource: undefined })) })) as Draft;
    expect(restoredDraft(baseline, old).variants[0]).toMatchObject({ cost: "7", costSeen: 700 });
  });
});

describe("a CJ price that can't be found", () => {
  it("is reported after the save with what is known, and found once the option is chosen", async () => {
    const { product, variants } = lamp(), url = lampUrl();
    variants().forEach((row, index) => Object.assign(row, { supplier_url: url, supplier_sku: index ? "SKU-White" : null }));
    const { data } = await suppliers({ action: "record-costs", productId: product.id });
    expect(data).toMatchObject({ updated: 1, unmatched: 1, costs: [{ unit_cost: null }, { unit_cost: 700, supplier_shipping: 800, cost_source: "cj" }] });
    variants()[0].supplier_sku = "SKU-Black";
    expect((await suppliers({ action: "record-costs", productId: product.id })).data).toMatchObject({ unmatched: 0, costs: [{ unit_cost: 500 }, { unit_cost: 700 }] });
  });
});

describe("before a product first goes on sale", () => {
  it("asks for its cost once, by name, and publishes anyway when told to", async () => {
    const { product, variants } = lamp(), body = await request(product.id, undefined, "published");
    const held = await stores(body);
    expect(held).toMatchObject({ status: 409, data: { error_code: "PROFIT_CHECK", profit: null, uncosted: [{ name: "Glow Lamp", options: [{ cost: null }, { cost: null }] }] } });
    expect(held.data.error).toBe("PodStore doesn't know what Glow Lamp costs you, so it can't show your profit on it or warn you about a loss.");
    expect(state.products[0].status).toBe("draft");
    expect((await stores({ ...body, acknowledged: true })).status).toBe(200);
    expect(state.products[0].status).toBe("published");
    expect(variants()[0].unit_cost).toBeNull();
    // It's on sale now, so later saves don't ask again.
    expect((await stores(await request(product.id, undefined, "published"))).status).toBe(200);
  });

  it("goes straight through once a cost is typed there, saved or not", async () => {
    const { product, variants } = lamp(), body = await request(product.id, undefined, "published");
    const { data } = await stores(body), typed = costEntries(data.uncosted, { [product.id]: { cost: "12" } });
    expect(typed).toHaveLength(variants().length);
    const next = await request(product.id, (draft) => withGivenCosts(draft, typed), "published");
    expect((await stores(next)).status).toBe(200);
    expect(variants().map((row) => row.unit_cost)).toEqual([1200, 1200]);
  });

  it("doesn't ask for a hidden option, or for one CJ is about to price", async () => {
    const { product } = lamp(), url = lampUrl();
    const matched = await request(product.id, (draft) => ({ ...draft, variants: draft.variants.map((variant, index) => ({ ...variant, supplierUrl: url, supplierSku: index ? "SKU-White" : "SKU-Black" })) }));
    expect(await uncostedInEditor(STORE_ID, matched)).toEqual([]);
    const [first, ...rest] = matched.variants;
    expect((await uncostedInEditor(STORE_ID, { ...matched, variants: [{ ...first, supplier_sku: null }, ...rest] }))[0].options).toHaveLength(1);
    const hidden = await request(product.id, (draft) => ({ ...draft, variants: draft.variants.map((variant) => ({ ...variant, active: false })) }));
    expect(await uncostedInEditor(STORE_ID, hidden)).toEqual([]);
  });

  it("names a storefront's new products, not the ones already on sale in it", async () => {
    const { product, variants } = lamp(), site = { ...starterSite("Studio", "catalog"), productIds: [product.id] };
    const front = seedStorefront(site, STORE_ID, false);
    expect(await uncostedInStorefront(STORE_ID, front.id, site)).toMatchObject([{ name: "Glow Lamp" }]);
    expect(await uncostedInStorefront(OTHER, front.id, site)).toEqual([]);
    product.status = "published"; state.storefronts[0].site_published = { ...site, id: front.id } as never;
    expect(await uncostedInStorefront(STORE_ID, front.id, site)).toEqual([]);
    product.status = "draft";
    for (const row of variants()) row.unit_cost = 0;
    expect(await uncostedInStorefront(STORE_ID, front.id, site)).toEqual([]);
  });
});

describe("costs typed in the profit table", () => {
  it("are saved together, and leave what was left empty as it was", async () => {
    const { product, variants } = lamp(), [black, white] = variants();
    product.status = "published"; black.supplier_shipping = 300;
    const { uncosted } = await profitCheck({ kind: "commission", percent: 10 }, STORE_ID);
    expect(uncosted).toMatchObject([{ productId: product.id, options: [{ id: black.id, cost: null, shipping: 300 }, { id: white.id }] }]);
    expect(await margins({ action: "costs", costs: [{ variantId: black.id, unitCost: "12.5", supplierShipping: "" }, { variantId: white.id, unitCost: "0", supplierShipping: "3" }] })).toMatchObject({ status: 200, data: { saved: 2 } });
    expect(variants()[0]).toMatchObject({ unit_cost: 1250, supplier_shipping: 300, cost_source: "manual" });
    expect(variants()[1]).toMatchObject({ unit_cost: 0, supplier_shipping: 300 });
    expect((await profitCheck({ kind: "commission", percent: 10 }, STORE_ID)).uncosted).toBeUndefined();
  });

  it("can't touch another merchant's option, not even beside your own", async () => {
    const { variants } = lamp(), [mine, theirs] = variants();
    theirs.store_id = OTHER;
    expect((await margins({ action: "costs", costs: [{ variantId: mine.id, unitCost: "5" }, { variantId: theirs.id, unitCost: "5" }] })).status).toBe(404);
    expect([mine.unit_cost, theirs.unit_cost]).toEqual([null, null]);
    for (const costs of [[], [{ variantId: mine.id }], [{ variantId: mine.id, unitCost: "-1" }], [{ variantId: mine.id, unitCost: "lots" }], "x"]) expect((await margins({ action: "costs", costs })).status).toBe(400);
  });

  it("count in the editor before they're saved", async () => {
    const { product, variants } = lamp();
    state.workspace_apps = [];
    const typed = new Map(variants().map((row) => [row.id, { cost: 1000, shipping: 500 }]));
    const check = await profitCheck({ kind: "free-shipping", threshold: 1000, productId: product.id, costs: typed }, STORE_ID);
    expect(check).toMatchObject({ unknown: 0 });
    expect(check.uncosted).toBeUndefined();
  });

  it("go on every option unless they're typed apart", () => {
    const terms = { paidBy: "buyer" as const, ownRate: null }, line = (id: string) => ({ id, option: id, price: 4900, cost: null, shipping: null, terms });
    const products: UncostedProduct[] = [{ productId: "p", name: "Tee", currency: "usd", options: [line("s"), line("m")] }];
    expect(costEntries(products, { p: { cost: "$1,000.5" } })).toEqual([{ id: "s", cost: "1000.50", shipping: "" }, { id: "m", cost: "1000.50", shipping: "" }]);
    expect(costEntries(products, { m: { shipping: "3" } })).toEqual([{ id: "m", cost: "", shipping: "3" }]);
    expect([badCosts({ p: { cost: "abc" } }), badCosts({ p: { cost: "" } })]).toEqual([true, false]);
  });
});

describe("a copied product", () => {
  it("keeps its costs", async () => {
    const { product, variants } = lamp();
    for (const row of variants()) Object.assign(row, { unit_cost: 700, supplier_shipping: 300, cost_source: "cj" });
    const { id } = await duplicateStore({ id: product.id }, STORE_ID);
    expect(state.product_variants.filter((row) => row.product_id === id)).toEqual(variants().map(() => expect.objectContaining({ unit_cost: 700, supplier_shipping: 300, cost_source: "cj" })));
  });
});

describe("assistants", () => {
  it("are told which costs to ask for, and can save them", async () => {
    const { product, variants } = lamp(), { document } = await editableStore(product.id);
    const saved = await saveStoreDraft({ ...document, profiles: [] });
    expect(saved).toMatchObject({ missingCosts: { count: 2, next: expect.stringMatching(/Ask the merchant/) } });
    const next = await editableStore(product.id);
    const done = await saveStoreDraft({ ...next.document, profiles: [], variants: next.document.variants.map((variant) => ({ ...variant, unit_cost: 900 })) });
    expect(done).not.toHaveProperty("missingCosts");
    expect(variants()[0]).toMatchObject({ unit_cost: 900, cost_source: "manual" });
  });

  it("can't publish past a missing cost without the merchant's yes", async () => {
    const { product } = lamp();
    await expect(assistantPublishProduct(STORE_ID, product.id, product.revision, product.name)).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/ask what each one costs them.*profit_warning_accepted/) });
    expect(state.products[0].status).toBe("draft");
    await assistantPublishProduct(STORE_ID, product.id, product.revision, product.name, true);
    expect(state.products[0].status).toBe("published");
  });

  it("suggest a cost for a live product, which only counts once approved", async () => {
    const { product, variants } = lamp();
    product.status = "published";
    const { document } = await editableStore(product.id);
    const { listSuggestions, decideSuggestion } = await import("../lib/change-suggestions");
    await saveStoreDraft({ ...document, variants: document.variants.map((variant) => ({ ...variant, unit_cost: 900 })) });
    const [review] = await listSuggestions(STORE_ID, product.id);
    expect(review.lines[0].changes).toEqual(["your cost set to $9"]);
    expect(variants()[0].unit_cost).toBeNull();
    await decideSuggestion(STORE_ID, review.id, "approve");
    expect(variants()[0].unit_cost).toBe(900);
  });
});

describe("the words beside a cost", () => {
  const money = (cents: number) => `$${(cents / 100).toFixed(2)}`, buyer = { paidBy: "buyer" as const, ownRate: null }, store = { paidBy: "store" as const, ownRate: null };
  it("say what's kept, what's lost, and what isn't counted", () => {
    expect(keepLine(4900, 1200, 500, buyer, money)).toMatchObject({ tone: "ok", text: expect.stringMatching(/^You keep about \$35\.\d\d on one \(7\d%\)\. After card fees/) });
    expect(keepLine(4900, 4900, 500, store, money)).toMatchObject({ tone: "loss", text: expect.stringMatching(/^You'd lose about \$/) });
    expect(keepLine(4900, 1200, null, store, money)?.text).toMatch(/isn't counted yet/);
    for (const bad of [keepLine(NaN, 1, 1, buyer, money), keepLine(4900, null, 1, buyer, money), keepLine(4900, 1, NaN, buyer, money)]) expect(bad).toBeNull();
  });
  it("name the products, and nothing when every cost is known", () => {
    expect(uncostedWarning([{ name: "A" }, { name: "B" }])).toMatch(/what A and B cost you/);
    expect(uncostedWarning([])).toBe("");
  });
});
