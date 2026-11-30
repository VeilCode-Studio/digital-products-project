import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import {
  resetFakes,
  state,
  seedProduct,
  seedStorefront,
  seedPhysicalStore,
  sessionsCreate,
  sessionsRetrieve,
  sendEmail,
  constructEvent,
  sessionsListLineItems,
} from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import {
  startCartCheckout as checkout,
  parseCartItems,
} from "../lib/cart-checkout";
import { fulfillCart } from "../lib/cart-fulfillment";
import { GET as download } from "../app/api/cart/download/route";
import { POST as connectedWebhook } from "../app/api/stripe-connect-webhook/route";
import type Stripe from "stripe";
beforeEach(() => {
  resetFakes();

  vi.spyOn(console, "error").mockImplementation(() => {});
});
async function startCartCheckout(storeId: string, id: string, items: unknown) {
  if (!state.storefronts.some((f) => f.store_id === storeId))
    seedStorefront(
      {
        ...starterSite("Studio", "catalog"),
        productIds: state.products
          .filter((p) => p.store_id === storeId)
          .map((p) => p.id),
      },
      storeId,
    );
  return checkout(storeId, id, items);
}
const selection = (
  productId: string,
  quantity = 1,
  variantId: string | null = null,
) => ({ productId, variantId, quantity });
function paid() {
  const c = state.checkouts[0];
  const result = {
    id: c.stripe_session_id,
    mode: "payment",
    payment_status: "paid",
    client_reference_id: c.id,
    currency: c.currency,
    amount_subtotal: c.amount,
    amount_total: c.amount + (c.cart_snapshot?.shippingAmount ?? 0),
    total_details: {
      amount_discount: 0,
      amount_shipping: c.cart_snapshot?.shippingAmount ?? 0,
    },
    metadata: {
      app: "veilcode-cart",
      storefront_id: c.cart_snapshot?.storefrontId,
      checkout_id: c.id,
      product_id: c.product_id,
      store_id: c.store_id,
    },
    customer_details: { email: "buyer@example.com", name: "Test buyer" },
    ...(c.kind === "physical"
      ? {
          collected_information: {
            shipping_details: {
              name: "Test buyer",
              address: {
                line1: "1 Test Street",
                city: "Austin",
                state: "TX",
                postal_code: "78701",
                country: "US",
              },
            },
          },
        }
      : {}),
  } as unknown as Stripe.Checkout.Session;
  state.sessions.set(result.id, {
    ...state.sessions.get(result.id),
    ...result,
  });
  return result;
}
it("rejects invalid quantities, duplicate lines and invalid variants", () => {
  expect(() => parseCartItems([])).toThrow();
  expect(() => parseCartItems([selection("product", 99)])).toThrow();
  expect(() =>
    parseCartItems([selection("product"), selection("product")]),
  ).toThrow("repeated");
  expect(() =>
    parseCartItems([selection("product", 1, "not-a-uuid")]),
  ).toThrow();
});
it("reserves a multi-product cart from server prices and reuses the same checkout on retry", async () => {
  const a = seedProduct(),
    b = seedProduct({ name: "Second guide", price_amount: 1900 });
  const id = randomUUID(),
    items = [selection(a.id), selection(b.id)];
  await startCartCheckout(STORE_ID, id, items);
  expect(state.checkouts[0].amount).toBe(4800);
  expect(sessionsCreate).toHaveBeenCalledWith(
    expect.objectContaining({
      line_items: expect.arrayContaining([
        expect.objectContaining({
          price_data: expect.objectContaining({ unit_amount: 1900 }),
        }),
      ]),
    }),
    expect.objectContaining({ idempotencyKey: `cart-${id}` }),
  );
  await startCartCheckout(STORE_ID, id, items.toReversed());
  expect(sessionsCreate).toHaveBeenCalledTimes(1);
  expect(sessionsRetrieve).toHaveBeenCalled();
  await expect(
    startCartCheckout(STORE_ID, id, [selection(a.id)]),
  ).rejects.toMatchObject({ status: 409 });
});
it("rejects drafts, foreign products, mixed currencies and digital quantities", async () => {
  const a = seedProduct(),
    draft = seedProduct({ status: "draft" }),
    foreign = seedProduct({ store_id: randomUUID() }),
    gbp = seedProduct({ currency: "gbp" });
  for (const invalid of [
    [selection(draft.id)],
    [selection(foreign.id)],
    [selection(a.id), selection(gbp.id)],
    [selection(a.id, 2)],
  ]) {
    await expect(
      startCartCheckout(STORE_ID, randomUUID(), invalid),
    ).rejects.toBeInstanceOf(Error);
  }
  expect(sessionsCreate).not.toHaveBeenCalled();
});
it("combines physical and digital goods and charges one delivery rate per shipping profile", async () => {
  const a = seedProduct();
  const physical = seedPhysicalStore();
  await startCartCheckout(STORE_ID, randomUUID(), [
    selection(a.id),
    selection(physical.product.id, 2, physical.variants[0].id),
    selection(physical.product.id, 1, physical.variants[1].id),
  ]);
  const cart = state.checkouts[0].cart_snapshot!;
  expect(cart.lines).toHaveLength(3);
  expect(cart.physical?.items).toHaveLength(2);
  expect(cart.shippingAmount).toBe(0);
  expect(state.checkouts[0].amount).toBe(2900 + 2 * 4900 + 5400);
  expect(sessionsCreate).toHaveBeenCalledWith(
    expect.objectContaining({
      shipping_address_collection: { allowed_countries: ["US"] },
      line_items: expect.any(Array),
    }),
    expect.any(Object),
  );
});
it("scopes direct charges to the merchant and never falls back after disconnect", async () => {
  const merchant = randomUUID(),
    owner = randomUUID();
  state.stores.push({ ...state.stores[0], id: merchant, owner_user_id: owner });
  const p = seedProduct({
    store_id: merchant,
    storage_path: `${merchant}/owned/downloads/file.pdf`,
  });
  const connection = {
    id: randomUUID(),
    store_id: merchant,
    external_account_id: "acct_merchant",
    provider: "stripe" as const,
    livemode: false,
    is_current: true,
    status: "connected" as const,
    charges_enabled: true,
    payouts_enabled: true,
    country: "GB",
    requirements: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    integration: "accounts_v2" as const,
  };
  state.payment_connections.push(connection);
  await startCartCheckout(merchant, randomUUID(), [selection(p.id)]);
  expect(sessionsCreate).toHaveBeenCalledWith(
    expect.any(Object),
    expect.objectContaining({ stripeAccount: "acct_merchant" }),
  );
  connection.status = "disconnected" as "connected";
  await expect(
    startCartCheckout(merchant, randomUUID(), [selection(p.id)]),
  ).rejects.toThrow("finish its Stripe");
  expect(sessionsCreate).toHaveBeenCalledTimes(1);
});
it("fulfills every digital item once and issues independently limited download links", async () => {
  const a = seedProduct(),
    b = seedProduct({ name: "Second guide" });
  await startCartCheckout(STORE_ID, randomUUID(), [
    selection(a.id),
    selection(b.id),
  ]);
  const session = paid();
  await fulfillCart(session, null);
  await fulfillCart(session, null);
  expect(state.orders).toHaveLength(1);
  expect(state.cart_downloads).toHaveLength(2);
  expect(sendEmail).toHaveBeenCalledTimes(1);
  const message = sendEmail.mock.calls[0][0];
  const links = [
    ...message.text.matchAll(
      /\/api\/cart\/download\?token=([A-Za-z0-9_-]{43})/g,
    ),
  ].map((m: RegExpMatchArray) => m[1]);
  expect(links).toHaveLength(2);
  for (let i = 0; i < 5; i++)
    expect(
      (
        await download(
          new Request(
            `https://delivery.example.com/api/cart/download?token=${links[0]}`,
          ),
        )
      ).headers.get("location"),
    ).toContain("private-file");
  expect(
    (
      await download(
        new Request(
          `https://delivery.example.com/api/cart/download?token=${links[0]}`,
        ),
      )
    ).headers.get("location"),
  ).toContain("download-error");
  expect(
    (
      await download(
        new Request(
          `https://delivery.example.com/api/cart/download?token=${links[1]}`,
        ),
      )
    ).headers.get("location"),
  ).toContain("private-file");
});
it("records mixed orders for physical fulfillment and emails all downloads together", async () => {
  const a = seedProduct();
  const physical = seedPhysicalStore();
  await startCartCheckout(STORE_ID, randomUUID(), [
    selection(a.id),
    selection(physical.product.id, 1, physical.variants[0].id),
  ]);
  await fulfillCart(paid(), null);
  expect(state.orders[0]).toMatchObject({
    kind: "physical",
    fulfillment_status: "needs_ordering",
    email_status: "sent",
  });
  expect(state.orders[0].physical_snapshot?.items).toHaveLength(1);
  expect(state.cart_downloads).toHaveLength(1);
  expect(sendEmail.mock.calls[0][0].text).toContain("Shipping to:");
});
it("never fulfills unpaid, modified-total or wrong-account events", async () => {
  const a = seedProduct();
  await startCartCheckout(STORE_ID, randomUUID(), [selection(a.id)]);
  const session = paid();
  await fulfillCart({ ...session, payment_status: "unpaid" }, null);
  state.sessions.set(session.id, {
    ...state.sessions.get(session.id),
    amount_total: 1,
  });
  await fulfillCart(session, null);
  await fulfillCart(
    { ...session, metadata: { ...session.metadata, store_id: randomUUID() } },
    null,
  );
  expect(state.orders).toHaveLength(0);
  const event = new Request(
    "https://delivery.example.com/api/stripe-connect-webhook",
    {
      method: "POST",
      headers: { "stripe-signature": "sig" },
      body: JSON.stringify({
        type: "checkout.session.completed",
        livemode: false,
        account: "acct_unknown",
        data: { object: session },
      }),
    },
  );
  await connectedWebhook(event);
  expect(constructEvent).toHaveBeenCalled();
  expect(state.orders).toHaveLength(0);
  expect(sendEmail).not.toHaveBeenCalled();
});

it("rejects modified paid line items and retries safely after Stripe verification outages", async () => {
  const product = seedProduct();
  await startCartCheckout(STORE_ID, randomUUID(), [selection(product.id)]);
  const session = paid();
  sessionsListLineItems.mockResolvedValueOnce({
    has_more: false,
    data: [
      {
        quantity: 1,
        currency: "usd",
        price: {
          unit_amount: 1,
          product: {
            metadata: {
              store_id: STORE_ID,
              product_id: product.id,
              variant_id: "",
            },
          },
        },
      },
    ],
  });
  await fulfillCart(session, null);
  expect(state.orders).toHaveLength(0);
  sessionsRetrieve.mockRejectedValueOnce(new Error("Stripe unavailable"));
  await expect(fulfillCart(session, null)).rejects.toThrow(
    "Stripe unavailable",
  );
  expect(state.orders).toHaveLength(0);
  await fulfillCart(session, null);
  expect(state.orders[0].email_status).toBe("sent");
});
it("revokes cart downloads after full refund and isolates expiry and independent counters", async () => {
  const product = seedProduct();
  await startCartCheckout(STORE_ID, randomUUID(), [selection(product.id)]);
  await fulfillCart(paid(), null);
  const row = state.cart_downloads[0];
  row.expires_at = new Date(Date.now() - 1000).toISOString();
  const result = await (
    await import("./fakes")
  ).rpc("consume_cart_download", { p_hash: row.token_hash });
  expect(result.data).toEqual([]);
  row.expires_at = new Date(Date.now() + 100000).toISOString();
  state.orders[0].refunded_amount = state.orders[0].amount_total;
  expect(
    (
      await (
        await import("./fakes")
      ).rpc("consume_cart_download", { p_hash: row.token_hash })
    ).data,
  ).toEqual([]);
});
