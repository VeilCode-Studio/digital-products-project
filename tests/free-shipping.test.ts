import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedPhysicalStore, seedStorefront, sessionsCreate, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { parseStoreSite, SiteError, starterSite } from "../lib/store-site";
import { parseStorePage, starterStorePage } from "../lib/store-page";
import { withApps } from "../lib/apps";
import { FreeShippingError, leftForFreeShipping, parseFreeShipping, shipsFree } from "../lib/free-shipping";
import { startCartCheckout } from "../lib/cart-checkout";
import { startPhysicalCheckout } from "../lib/physical-checkout";

const BLACK = "0b5e3c3e-6f4a-4f63-9a3c-1f0d3a1e2b01";

beforeEach(() => {
  resetFakes();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("free-shipping goal", () => {
  it("is an amount from $1 to $10,000", () => {
    expect(parseFreeShipping(undefined)).toBeUndefined();
    expect(parseFreeShipping(null)).toBeUndefined();
    expect(parseFreeShipping({ threshold: 5000, extra: 1 })).toEqual({ threshold: 5000 });
    for (const bad of [{ threshold: 99 }, { threshold: 1_000_001 }, { threshold: 50.5 }, { threshold: "5000" }, 5000, []])
      expect(() => parseFreeShipping(bad)).toThrow(FreeShippingError);
    expect(shipsFree(5000, { threshold: 5000 })).toBe(true);
    expect(shipsFree(4999, { threshold: 5000 })).toBe(false);
    expect(shipsFree(9999, null)).toBe(false);
    expect(leftForFreeShipping(3800, { threshold: 5000 })).toBe(1200);
    expect(leftForFreeShipping(6000, { threshold: 5000 })).toBe(0);
  });

  it("is saved with storefronts and store pages, and hidden from shoppers without the app", () => {
    const site = parseStoreSite({ ...starterSite("Hearth", "catalog"), freeShipping: { threshold: 7500 } });
    expect(site.freeShipping).toEqual({ threshold: 7500 });
    expect(() => parseStoreSite({ ...starterSite("Hearth", "catalog"), freeShipping: { threshold: 1 } })).toThrow(SiteError);
    expect(withApps(site, []).freeShipping).toBeUndefined();
    expect(withApps(site, ["free_shipping"]).freeShipping).toEqual({ threshold: 7500 });

    const page = parseStorePage({ ...starterStorePage(), freeShipping: { threshold: 5000 } }, STORE_ID, "glow-lamp");
    expect(page.freeShipping).toEqual({ threshold: 5000 });
    expect(parseStorePage(starterStorePage(), STORE_ID, "glow-lamp")).not.toHaveProperty("freeShipping");
    expect(() => parseStorePage({ ...starterStorePage(), freeShipping: { threshold: 0 } }, STORE_ID, "glow-lamp")).toThrow(/page\.freeShipping/);
  });
});

describe("free shipping in the storefront bag", () => {
  async function bag(quantity: number, apps: string[]) {
    const physical = seedPhysicalStore();
    // The cheapest rate costs $6 here, so free shipping shows.
    state.shipping_rates.find((rate) => rate.id === "rate-free")!.amount = 600;
    for (const app of apps) state.workspace_apps.push({ store_id: STORE_ID, app_key: app });
    const row = seedStorefront({ ...starterSite("Hearth", "catalog"), productIds: [physical.product.id], freeShipping: { threshold: 10000 } });
    await startCartCheckout(STORE_ID, randomUUID(), [{ productId: physical.product.id, variantId: BLACK, quantity }], row.id);
    return state.checkouts[0].cart_snapshot!;
  }

  it("is free once the goods reach the amount", async () => {
    const cart = await bag(3, ["free_shipping"]);
    expect(cart.shippingAmount).toBe(0);
    expect(cart.physical?.shippingOptions).toEqual([expect.objectContaining({ rateId: "cart-free", name: "Free shipping", amount: 0 })]);
    expect(sessionsCreate.mock.calls[0][0].shipping_options[0].shipping_rate_data).toMatchObject({ display_name: "Free shipping", fixed_amount: { amount: 0 } });
  });

  it("charges delivery below the amount, or without the app", async () => {
    expect((await bag(2, ["free_shipping"])).shippingAmount).toBe(600);
    resetFakes();
    expect((await bag(3, [])).shippingAmount).toBe(600);
  });
});

describe("free shipping for a single-product store", () => {
  async function order(quantity: number, apps: string[]) {
    seedPhysicalStore();
    state.shipping_rates.find((rate) => rate.id === "rate-free")!.amount = 600;
    const product = state.products.find((p) => p.id === "glow-lamp")!;
    product.page = { ...(product.page as Record<string, unknown>), freeShipping: { threshold: 10000 } };
    for (const app of apps) state.workspace_apps.push({ store_id: STORE_ID, app_key: app });
    const checkoutId = randomUUID();
    await startPhysicalCheckout({ productId: "glow-lamp", variantId: BLACK, quantity, checkoutId });
    return state.checkouts.find((row) => row.id === checkoutId)!.physical_snapshot!.shippingOptions;
  }

  it("makes the cheapest rate free once the order reaches the amount", async () => {
    expect(await order(3, ["free_shipping"])).toEqual([
      expect.objectContaining({ rateId: "rate-free", amount: 0 }),
      expect.objectContaining({ rateId: "rate-express", amount: 995 }),
    ]);
  });

  it("keeps the usual rates below the amount, or without the app", async () => {
    expect((await order(2, ["free_shipping"]))[0].amount).toBe(600);
    resetFakes();
    expect((await order(3, []))[0].amount).toBe(600);
  });
});
