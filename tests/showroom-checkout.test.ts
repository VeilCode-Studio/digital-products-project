import { randomUUID } from "node:crypto";
import { beforeEach, expect, it } from "vitest";
import { resetFakes, seedStorefront, seedProduct, seedPhysicalStore, sessionsCreate, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { parseStoreSite, starterSite } from "../lib/store-site";
import { startCheckout } from "../lib/checkout";
import { startPhysicalCheckout } from "../lib/physical-checkout";
import { startCartCheckout } from "../lib/cart-checkout";
import { startGiftCardCheckout } from "../lib/gift-cards";
import { requireStorefrontCheckout } from "../lib/storefront-checkout";

beforeEach(resetFakes);

it("preserves an explicit showroom setting without changing existing selling stores", () => {
  const site = starterSite("Showroom", "catalog");
  expect(parseStoreSite({ ...site, checkoutEnabled: false }).checkoutEnabled).toBe(false);
  expect(parseStoreSite(site).checkoutEnabled).toBeUndefined();
});

it("blocks direct physical, direct digital, bag and gift-card payments before Stripe or reservations", async () => {
  const id = randomUUID();
  const digital = seedProduct({ storefront_id: id });
  const { product: physical } = seedPhysicalStore({ storefront_id: id });
  seedStorefront({ ...starterSite("Showroom", "catalog"), id, checkoutEnabled: false,
    productIds: [digital.id, physical.id], giftCards: { enabled: true, amounts: [2500], currency: "usd" } });
  const blocked = { status: 409, message: "This is a showroom. Checkout is disabled." };
  await expect(startCheckout(digital.id, randomUUID())).rejects.toMatchObject(blocked);
  await expect(startPhysicalCheckout({ productId: physical.id, variantId: randomUUID(), quantity: 1, checkoutId: randomUUID() })).rejects.toMatchObject(blocked);
  await expect(startCartCheckout(STORE_ID, randomUUID(), [{ productId: digital.id, variantId: null, quantity: 1 }], id)).rejects.toMatchObject(blocked);
  await expect(startGiftCardCheckout({ storeId: STORE_ID, storefrontId: id, amount: 2500 })).rejects.toMatchObject(blocked);
  expect(sessionsCreate).not.toHaveBeenCalled();
  expect(state.checkouts).toHaveLength(0);
});

it("leaves unrelated storefronts and standalone products enabled", async () => {
  const id = randomUUID();
  seedStorefront({ ...starterSite("Shop", "catalog"), id });
  await expect(requireStorefrontCheckout(STORE_ID, id)).resolves.toBeUndefined();
  await expect(requireStorefrontCheckout(STORE_ID, null)).resolves.toBeUndefined();
});
