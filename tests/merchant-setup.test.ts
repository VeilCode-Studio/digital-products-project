import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { OWNER_ID, resetFakes, state, seedProduct, storageExists, seedPhysicalStore, accountsRetrieve } from "./fakes";
import { merchantSetup } from "../lib/merchant-setup";
import { setupSteps } from "../lib/setup-state";
import { stubDevelopment } from "./env";
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (key: string) => jar.has(key) ? { value: jar.get(key) } : undefined }) }));
import { POST } from "../app/api/admin/setup/route";
const merchant = "5e46ab45-1909-4087-81f2-1004d7c46689";
const request = (body: unknown, origin = "http://localhost:3000") => new Request("http://localhost:3000/api/admin/setup", { method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(body) });
beforeEach(() => {
  resetFakes(); jar.clear(); stubDevelopment(); vi.stubEnv("WORKSPACE_ONBOARDING_ENABLED", "true");
  state.stores.push({ ...state.stores[0], id: merchant, owner_user_id: OWNER_ID, name: "Merchant", onboarding_kind: null, onboarding_completed_at: null });
  state.stores[0].owner_user_id = null;
  jar.set("veilcode_owner", "owner-token");
});
function connect() {
  const now = new Date().toISOString();
  state.payment_connections.push({ id: randomUUID(), store_id: merchant, provider: "stripe", external_account_id: "acct_merchant", livemode: false, is_current: true, status: "connected", charges_enabled: true, payouts_enabled: true, country: "GB", requirements: [], created_at: now, updated_at: now });
}
it("derives physical delivery steps and never permits launch while a prerequisite is missing", () => {
  const facts = { profile: true, product: true, physical: false, shipping: false, payments: true, published: true };
  expect(setupSteps(facts)).toHaveLength(4);
  expect(setupSteps({ ...facts, physical: true })).toHaveLength(5);
  expect(setupSteps({ ...facts, payments: false }).at(-1)?.done).toBe(false);
  expect(setupSteps({ ...facts, physical: true }).at(-1)?.done).toBe(false);
});
it("saves preferences only in the authenticated workspace and ignores a forged store ID", async () => {
  const original = structuredClone(state.stores[0]);
  const result = await POST(request({ action: "kind", kind: "physical", storeId: original.id, completed: true }));
  expect(result.status).toBe(200);
  expect(state.stores[0]).toEqual(original);
  expect((await merchantSetup(merchant)).kind).toBe("physical");
  expect(state.stores[1].onboarding_completed_at).toBeNull();
});
it("rejects anonymous and cross-origin writes, malformed kinds and fabricated completion", async () => {
  expect((await POST(request({ action: "kind", kind: "digital" }, "https://other.example"))).status).toBe(403);
  jar.clear(); expect((await POST(request({ action: "kind", kind: "digital" }))).status).toBe(401);
  jar.set("veilcode_owner", "owner-token");
  expect((await POST(request({ action: "kind", kind: "other" }))).status).toBe(400);
  expect((await POST(request({ action: "complete", ready: true, completed: 4 }))).status).toBe(409);
  expect(state.stores[1].onboarding_completed_at).toBeNull();
});
it("requires this merchant's published, downloadable product and connected payment account", async () => {
  seedProduct(); connect();
  expect((await merchantSetup(merchant)).product).toBeNull();
  const product = seedProduct({ store_id: merchant, status: "draft" });
  expect((await POST(request({ action: "complete" }))).status).toBe(409);
  product.status = "published";
  expect((await POST(request({ action: "complete" }))).status).toBe(200);
  expect((await merchantSetup(merchant)).finished).toBe(true);
  storageExists.mockResolvedValue({ data: false, error: null });
  expect((await merchantSetup(merchant)).finished).toBe(false);
  expect((await POST(request({ action: "complete" }))).status).toBe(409);
});
it("does not borrow the platform account or another merchant's connection", async () => {
  seedProduct({ store_id: merchant });
  connect(); state.payment_connections[0].store_id = state.stores[0].id;
  expect((await merchantSetup(merchant)).steps.find(s => s.id === "payments")?.done).toBe(false);
  state.payment_connections[0].store_id = merchant;
  expect((await merchantSetup(merchant)).ready).toBe(true);
  state.payment_connections[0].status = "disconnected";
  expect((await merchantSetup(merchant)).ready).toBe(false);
});
it("checks actual delivery rates and policies for physical products", async () => {
  const { product } = seedPhysicalStore();
  product.store_id = merchant;
  product.page = { version: 1, sections: [{ id: "hero", type: "hero", data: { headline: "Glow", media: [{ path: `${merchant}/${product.id}/media/a.webp`, kind: "image", alt: "Lamp" }] } }] };
  state.product_variants.forEach(v => { v.store_id = merchant; v.image_path = null; });
  state.shipping_profiles.push({ id: "profile-1", store_id: merchant, name: "Delivery", created_at: new Date().toISOString() });
  state.shipping_rates.forEach(r => r.store_id = merchant);
  connect();
  expect((await merchantSetup(merchant)).shippingProblems).toEqual([]);
  state.shipping_rates.forEach(r => r.active = false);
  product.policies = {};
  const setup = await merchantSetup(merchant);
  expect(setup.steps.find(s => s.id === "shipping")?.done).toBe(false);
  expect(setup.shippingProblems).toHaveLength(2);
});
it("treats a storage outage as unverified and never completes setup", async () => {
  seedProduct({ store_id: merchant }); connect();
  storageExists.mockRejectedValue(new Error("Storage unavailable"));
  const setup = await merchantSetup(merchant);
  expect(setup.ready).toBe(false); expect(setup.productProblems.join(" ")).toContain("could not be verified");
});
it("rechecks Stripe before finishing and rejects a newly restricted account or verification outage", async () => {
  seedProduct({ store_id: merchant }); connect();
  accountsRetrieve.mockRejectedValueOnce(new Error("Stripe unavailable"));
  expect((await POST(request({ action: "complete" }))).status).toBe(503);
  expect(state.stores[1].onboarding_completed_at).toBeNull();
  accountsRetrieve.mockResolvedValueOnce({ id: "acct_merchant", charges_enabled: false, payouts_enabled: true, capabilities: { card_payments: "inactive" }, requirements: { currently_due: ["business_profile.url"] } });
  expect((await POST(request({ action: "complete" }))).status).toBe(409);
  expect(state.stores[1].onboarding_completed_at).toBeNull();
  expect(state.payment_connections[0].status).toBe("restricted");
});
