import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedPhysicalStore, seedStorefront, sessionsCreate, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import { parseVariants, StoreInputError } from "../lib/store-input";
import { lowStock, soldOut, stockProblem } from "../lib/stock";
import { startPhysicalCheckout } from "../lib/physical-checkout";
import { startCartCheckout } from "../lib/cart-checkout";
import { getStorefront } from "../lib/storefront";
import { siteProducts } from "../lib/site-products";
import { settleSaved, stockInput, variantInputs, type Draft } from "../components/store-editor/draft";
import { GET as storeFeed } from "../app/feeds/stores/[file]/route";

const BLACK = "0b5e3c3e-6f4a-4f63-9a3c-1f0d3a1e2b01";
const WHITE = "0b5e3c3e-6f4a-4f63-9a3c-1f0d3a1e2b02";
const variantRow = (id: string) => state.product_variants.find((variant) => variant.id === id)!;

beforeEach(() => {
  resetFakes();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("stock counts", () => {
  const base = { id: BLACK, options: { Colour: "Black" }, price_amount: 4900 };

  it("are a whole number from 0 to 1,000,000, or not counted", () => {
    expect(parseVariants([base], STORE_ID, "glow-lamp")[0]).toMatchObject({ stock: null, stock_seen: null });
    expect(parseVariants([{ ...base, stock: 0, stock_seen: 4 }], STORE_ID, "glow-lamp")[0]).toMatchObject({ stock: 0, stock_seen: 4 });
    expect(parseVariants([{ ...base, stock: 1_000_000 }], STORE_ID, "glow-lamp")[0].stock).toBe(1_000_000);
    for (const stock of [-1, 1.5, "5", 1_000_001, Number.NaN]) expect(() => parseVariants([{ ...base, stock }], STORE_ID, "glow-lamp")).toThrow(StoreInputError);
  });

  it("sell out at 0, say how many are left when low, and refuse more than are left", () => {
    expect(soldOut({ stock: 0 })).toBe(true);
    expect(soldOut({ stock: null })).toBe(false);
    expect(soldOut({})).toBe(false);
    expect(lowStock({ stock: 3 })).toBe(3);
    expect(lowStock({ stock: 6 })).toBeNull();
    expect(lowStock({ stock: 0 })).toBeNull();
    expect(stockProblem({ stock: null }, 99, "Black")).toBeNull();
    expect(stockProblem({ stock: 2 }, 2, "Black")).toBeNull();
    expect(stockProblem({ stock: 2 }, 3, "Black")).toContain("Only 2");
    expect(stockProblem({ stock: 0 }, 1, "Black")).toContain("sold out");
  });

  it("are sent from the editor with the count it loaded, so orders in between aren't overwritten", () => {
    const variant = { id: BLACK, options: {}, price: "49", compareAt: "", sku: "", image: null, supplierUrl: "", supplierSku: "", active: true, stock: "12", stockSeen: 10, cost: "", costSeen: null, shipping: "", shippingSeen: null };
    const draft = { variants: [variant] } as unknown as Draft;
    expect(variantInputs(draft)[0]).toMatchObject({ stock: 12, stock_seen: 10 });
    expect(stockInput("")).toBeNull();
    expect(stockInput("1,200")).toBe(1200);
    expect(stockInput("two")).toBeNaN();
    expect(settleSaved(draft).variants[0].stockSeen).toBe(12);
  });
});

describe("shoppers", () => {
  it("see a sold-out option and how many are left, and can't check out more", async () => {
    seedPhysicalStore();
    variantRow(BLACK).stock = 0;
    variantRow(WHITE).stock = 2;
    const store = await getStorefront("glow");
    expect(store?.variants.find((variant) => variant.id === BLACK)).toMatchObject({ soldOut: true });
    expect(store?.variants.find((variant) => variant.id === WHITE)).toMatchObject({ left: 2 });
    expect(store?.variants.find((variant) => variant.id === WHITE)).not.toHaveProperty("soldOut");
    await expect(startPhysicalCheckout({ productId: "glow-lamp", variantId: BLACK, quantity: 1, checkoutId: randomUUID() })).rejects.toMatchObject({ status: 409, message: expect.stringContaining("sold out") });
    await expect(startPhysicalCheckout({ productId: "glow-lamp", variantId: WHITE, quantity: 3, checkoutId: randomUUID() })).rejects.toMatchObject({ status: 409, message: expect.stringContaining("Only 2") });
    await startPhysicalCheckout({ productId: "glow-lamp", variantId: WHITE, quantity: 2, checkoutId: randomUUID() });
    expect(sessionsCreate).toHaveBeenCalledTimes(1);
  });

  it("can't take more than are left through a storefront bag, which marks a sold-out product", async () => {
    const physical = seedPhysicalStore();
    variantRow(BLACK).stock = 1;
    const row = seedStorefront({ ...starterSite("Hearth", "catalog"), productIds: [physical.product.id] });
    await expect(startCartCheckout(STORE_ID, randomUUID(), [{ productId: physical.product.id, variantId: BLACK, quantity: 2 }], row.id)).rejects.toMatchObject({ status: 409 });
    variantRow(BLACK).stock = 0;
    variantRow(WHITE).stock = 0;
    const card = (await siteProducts(STORE_ID, false)).find((product) => product.id === physical.product.id)!;
    expect(card.soldOut).toBe(true);
    expect(card.variants.every((variant) => variant.soldOut)).toBe(true);
  });

  it("see sold-out options as out of stock on Google Shopping", async () => {
    seedPhysicalStore();
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "seo" });
    variantRow(BLACK).stock = 0;
    const xml = await (await storeFeed(new Request("https://delivery.example.com/x"), { params: Promise.resolve({ file: "glow-lamp.xml" }) })).text();
    expect(xml.match(/out_of_stock/g)).toHaveLength(1);
    expect(xml.match(/>in_stock</g)).toHaveLength(1);
  });
});
