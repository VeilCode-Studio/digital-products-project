import { randomUUID } from "node:crypto";
import { beforeEach, expect, it } from "vitest";
import { resetFakes, seedPhysicalOrder } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { findPhysicalOrder } from "../lib/fulfillment";
import { addressView, deliveryPromise, lateMethod, paymentBreakdown, shipByLabel } from "../lib/fulfil-view";
import type { Order } from "../lib/database.types";

beforeEach(() => resetFakes());
const snapshot = (shipping: Record<string, unknown>, processingDays?: { min: number; max: number }) => ({ physical_snapshot: { shipping: { name: "Free shipping", amount: 0, ...shipping }, processingDays } }) as unknown as Order;

it("opens an order only in its own workspace", async () => {
  const order = seedPhysicalOrder();
  expect((await findPhysicalOrder(order.id, STORE_ID))?.id).toBe(order.id);
  expect(await findPhysicalOrder(order.id, randomUUID())).toBeNull();
  expect(await findPhysicalOrder("not-an-id", STORE_ID)).toBeNull();
});

it("reads the checkout estimate as days to prepare plus days on the way", () => {
  const promise = deliveryPromise(snapshot({ minDays: 5, maxDays: 11 }, { min: 1, max: 3 }))!;
  expect(promise).toMatchObject({ arrives: { min: 6, max: 14 }, transit: { min: 5, max: 11 } });
  expect(deliveryPromise(snapshot({ minDays: null, maxDays: null }, { min: 1, max: 3 }))).toMatchObject({ arrives: null, transit: null });
});

it("warns only when a method really is later than the customer was told", () => {
  const promise = deliveryPromise(snapshot({ minDays: 5, maxDays: 11 }, { min: 1, max: 3 }));
  expect(lateMethod({ name: "Sensitive Pro", maxDays: 11 }, promise)).toBeNull();
  expect(lateMethod({ name: "Pure", maxDays: 14 }, promise)).toContain("17 business days");
  expect(lateMethod({ name: "Pure", maxDays: null }, promise)).toBeNull();
  expect(lateMethod({ name: "Pure", maxDays: 14 }, null)).toBeNull();
});

it("breaks down what was paid so the parts add up", () => {
  const order = { ...snapshot({ amount: 488 }), amount_total: 638, discount_amount: 1250, discount_code: "CLIP50", tax_amount: 100 } as Order;
  expect(paymentBreakdown(order)).toMatchObject({ goods: 1300, shipping: 488, tax: 100, discount: 1250, code: "CLIP50", total: 638 });
});

it("shows a ship-by date only while the order still has to ship", () => {
  const order = seedPhysicalOrder({ created_at: "2026-12-28T10:00:00Z" });
  expect(shipByLabel(order, new Date("2026-12-28T12:00:00Z"))?.tone).toBe("pending");
  expect(shipByLabel(order, new Date("2027-02-01T12:00:00Z"))).toMatchObject({ tone: "danger", text: expect.stringContaining("Overdue") });
  expect(shipByLabel({ ...order, fulfillment_status: "shipped" })).toBeNull();
});

it("copies an address without the phone number", () => {
  const view = addressView({ shipping_address: { name: "Sam Lee", line1: "1 Main St", line2: null, city: "New York", state: "NY", postal_code: "10001", country: "US", phone: "555" } } as never);
  expect(view).toMatchObject({ full: "Sam Lee\n1 Main St\nNew York\nNY\n10001\nUS", place: "New York, NY, US" });
});
