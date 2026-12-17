import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { productsUpdate, resetFakes, seedPhysicalStore, seedProduct, seedStorefront, sessionsCreate, state, taxSettingsRetrieve } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import { startCartCheckout } from "../lib/cart-checkout";
import { startPhysicalCheckout } from "../lib/physical-checkout";
import { startCheckout } from "../lib/checkout";
import { fulfillCart } from "../lib/cart-fulfillment";
import type Stripe from "stripe";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined), set: (name: string, value: string) => jar.set(name, value), delete: (name: string) => jar.delete(name) }) }));
import { POST as taxRoute } from "../app/api/admin/settings/tax/route";

const BLACK = "0b5e3c3e-6f4a-4f63-9a3c-1f0d3a1e2b01";
const store = () => state.stores.find((row) => row.id === STORE_ID) as { collect_tax?: boolean };
const stripeTaxOn = (defaultBehavior: string | null = "exclusive") =>
  taxSettingsRetrieve.mockResolvedValue({ status: "active", status_details: { active: {} }, defaults: { tax_behavior: defaultBehavior } });

beforeEach(() => {
  resetFakes();
  jar.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

async function bag() {
  const physical = seedPhysicalStore();
  const row = seedStorefront({ ...starterSite("Hearth", "catalog"), productIds: [physical.product.id] });
  await startCartCheckout(STORE_ID, randomUUID(), [{ productId: physical.product.id, variantId: BLACK, quantity: 1 }], row.id);
  return sessionsCreate.mock.calls[0][0];
}

describe("tax at checkout", () => {
  it("is left out until the owner opts in", async () => {
    stripeTaxOn();
    const session = await bag();
    expect(session).not.toHaveProperty("automatic_tax");
    expect(session.line_items[0].price_data).not.toHaveProperty("tax_behavior");
  });

  it("is left out when Stripe Tax isn't on, so checkout still works", async () => {
    store().collect_tax = true;
    expect(await bag()).not.toHaveProperty("automatic_tax");
  });

  it("adds tax on top of the bag's prices and delivery once both are on", async () => {
    store().collect_tax = true;
    stripeTaxOn();
    const session = await bag();
    expect(session.automatic_tax).toEqual({ enabled: true });
    expect(session.line_items[0].price_data.tax_behavior).toBe("exclusive");
    expect(session.shipping_options[0].shipping_rate_data.tax_behavior).toBe("exclusive");
  });

  it("names what is being taxed, so a seller's preset category never decides", async () => {
    store().collect_tax = true;
    stripeTaxOn();
    const session = await bag();
    expect(session.line_items[0].price_data.product_data.tax_code).toBe("txcd_99999999");
    expect(session.shipping_options[0].shipping_rate_data.tax_code).toBe("txcd_92010001");
    resetFakes();
    store().collect_tax = true;
    stripeTaxOn();
    seedPhysicalStore();
    await startPhysicalCheckout({ productId: "glow-lamp", variantId: BLACK, quantity: 1, checkoutId: randomUUID() });
    const single = sessionsCreate.mock.calls[0][0];
    expect(single.line_items[0].price_data.product_data.tax_code).toBe("txcd_99999999");
    expect(single.shipping_options.every((option: { shipping_rate_data: { tax_code?: string } }) => option.shipping_rate_data.tax_code === "txcd_92010001")).toBe(true);
  });

  it("sends no tax codes while tax is off", async () => {
    const session = await bag();
    expect(session.line_items[0].price_data.product_data).not.toHaveProperty("tax_code");
    expect(session.shipping_options[0].shipping_rate_data).not.toHaveProperty("tax_code");
  });

  it("codes a download's Stripe product as a digital good, only for stores that collect tax", async () => {
    stripeTaxOn();
    const product = seedProduct();
    await startCheckout(product.id, randomUUID());
    expect(productsUpdate.mock.calls[0][1]).not.toHaveProperty("tax_code");
    resetFakes();
    store().collect_tax = true;
    stripeTaxOn();
    await startCheckout(seedProduct().id, randomUUID());
    expect(productsUpdate.mock.calls[0][1]).toMatchObject({ tax_code: "txcd_10302000" });
  });

  it("adds tax to a single-product store's checkout", async () => {
    store().collect_tax = true;
    stripeTaxOn();
    seedPhysicalStore();
    await startPhysicalCheckout({ productId: "glow-lamp", variantId: BLACK, quantity: 1, checkoutId: randomUUID() });
    const session = sessionsCreate.mock.calls[0][0];
    expect(session.automatic_tax).toEqual({ enabled: true });
    expect(session.line_items[0].price_data.tax_behavior).toBe("exclusive");
    expect(session.shipping_options.every((option: { shipping_rate_data: { tax_behavior?: string } }) => option.shipping_rate_data.tax_behavior === "exclusive")).toBe(true);
  });

  it("taxes a download only when Stripe knows how to read its saved price", async () => {
    store().collect_tax = true;
    stripeTaxOn(null);
    await startCheckout(seedProduct().id, randomUUID());
    expect(sessionsCreate.mock.calls[0][0]).not.toHaveProperty("automatic_tax");
    resetFakes();
    store().collect_tax = true;
    stripeTaxOn("exclusive");
    await startCheckout(seedProduct().id, randomUUID());
    expect(sessionsCreate.mock.calls[0][0].automatic_tax).toEqual({ enabled: true });
  });
});

describe("taxed orders", () => {
  it("are fulfilled with the tax on top, and keep what was charged", async () => {
    store().collect_tax = true;
    stripeTaxOn();
    await bag();
    const c = state.checkouts[0];
    const shipping = c.cart_snapshot!.shippingAmount;
    const session = {
      id: c.stripe_session_id, mode: "payment", payment_status: "paid", client_reference_id: c.id, currency: c.currency,
      amount_subtotal: c.amount, amount_total: c.amount + shipping + 412,
      total_details: { amount_discount: 0, amount_shipping: shipping, amount_tax: 412 },
      metadata: { app: "veilcode-cart", storefront_id: c.cart_snapshot?.storefrontId, checkout_id: c.id, product_id: c.product_id, store_id: c.store_id },
      customer_details: { email: "buyer@example.com", name: "Test buyer" },
      collected_information: { shipping_details: { name: "Test buyer", address: { line1: "1 Test Street", city: "Austin", state: "TX", postal_code: "78701", country: "US" } } },
    } as unknown as Stripe.Checkout.Session;
    // A total that doesn't add up is still refused.
    state.sessions.set(session.id, { ...state.sessions.get(session.id), ...session, amount_total: session.amount_total! + 1 });
    await fulfillCart(session, null);
    expect(state.orders).toHaveLength(0);
    state.sessions.set(session.id, { ...state.sessions.get(session.id), ...session });
    await fulfillCart(session, null);
    expect(state.orders[0]).toMatchObject({ amount_total: c.amount + shipping + 412, tax_amount: 412 });
  });
});

describe("the tax switch in Settings", () => {
  const ask = (collect: unknown) =>
    taxRoute(new Request("https://delivery.example.com/api/admin/settings/tax", { method: "POST", headers: { "Content-Type": "application/json", origin: "https://delivery.example.com" }, body: JSON.stringify({ collect }) }));

  it("turns on only once Stripe Tax is on, and always turns off", async () => {
    expect((await ask(true)).status).toBe(401);
    jar.set("veilcode_owner", "owner-token");
    expect((await ask("yes")).status).toBe(400);
    const refused = await ask(true);
    expect(refused.status).toBe(409);
    expect((await refused.json()).error).toContain("Stripe Tax");
    expect(store().collect_tax).not.toBe(true);
    stripeTaxOn();
    expect((await ask(true)).status).toBe(200);
    expect(store().collect_tax).toBe(true);
    taxSettingsRetrieve.mockRejectedValue(new Error("Stripe is down"));
    expect((await ask(false)).status).toBe(200);
    expect(store().collect_tax).toBe(false);
  });
});
