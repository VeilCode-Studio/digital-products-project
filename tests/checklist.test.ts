import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getUser, OWNER_ID, resetFakes, seedPhysicalStore, seedProduct, seedStorefront, state } from "./fakes";
import { stubDevelopment } from "./env";
import { starterSite } from "../lib/store-site";
import { storeChecklists } from "../lib/checklist";
import { launchStatus } from "../lib/launch";
import { createShortLink } from "../lib/short-links";
import type { StoreChecklist } from "../lib/checklist-shared";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }) }));
import { GET, POST } from "../app/api/admin/checklist/route";

const merchant = "5e46ab45-1909-4087-81f2-1004d7c46689", other = "6e46ab45-1909-4087-81f2-1004d7c46689";
beforeEach(() => {
  resetFakes(); jar.clear(); stubDevelopment(); vi.stubEnv("WORKSPACE_ONBOARDING_ENABLED", "true");
  state.stores.push({ ...state.stores[0], id: merchant, owner_user_id: OWNER_ID, name: "Merchant" }, { ...state.stores[0], id: other, owner_user_id: randomUUID(), name: "Other" });
  state.stores[0].owner_user_id = null;
  state.workspace_apps.length = 0;
  jar.set("veilcode_owner", "owner-token");
});
const post = (body: unknown, origin = "http://localhost:3000") => POST(new Request("http://localhost:3000/api/admin/checklist", { method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(body) }));
const list = async (id: string) => (await storeChecklists(merchant)).find((entry) => entry.id === id)!;
const step = (entry: StoreChecklist, id: string) => entry.steps.find((s) => s.id === id);

/** A physical product of this merchant, sold in a storefront of its own. */
function shop(name = "Hearth", supplier: { supplier_url: string | null; supplier_sku?: string | null } = { supplier_url: null }) {
  const front = seedStorefront(starterSite(name, "catalog"), merchant), { product } = seedPhysicalStore({ id: randomUUID(), slug: name.toLowerCase(), store_id: merchant, storefront_id: front.id });
  product.page = { version: 1, sections: [{ id: "hero", type: "hero", data: { headline: "Glow", media: [{ path: `${merchant}/${product.id}/media/a.webp`, kind: "image", alt: "Lamp" }] } }] };
  for (const variant of state.product_variants.filter((v) => v.product_id === product.id)) Object.assign(variant, { store_id: merchant, image_path: null, unit_cost: 500 }, supplier);
  state.shipping_rates.forEach((rate) => { rate.store_id = merchant; });
  front.site_draft!.productIds = [product.id];
  front.site_published = structuredClone(front.site_draft);
  return { front, product };
}
const order = (product: string, extra: object = {}) => state.orders.push({ id: randomUUID(), store_id: merchant, product_id: product, kind: "physical", fulfillment_status: "needs_ordering", email_status: "sent", created_at: new Date().toISOString(), physical_snapshot: { items: [] }, ...extra } as never);

describe("one checklist per store", () => {
  it("shows CJ steps only where something is ordered from CJ", async () => {
    const cj = shop("Lamps", { supplier_url: "https://cjdropshipping.com/product/lamp-p-ABC123.html", supplier_sku: null });
    const printful = shop("Mugs", { supplier_url: null, supplier_sku: "printful:123" });
    const guide = seedProduct({ store_id: merchant, id: randomUUID(), slug: "guide" });
    const cjIds = (entry: StoreChecklist) => entry.steps.map((s) => s.id).filter((id) => id.startsWith("cj-") || id === "certificates" || id === "delivery-times");
    expect(cjIds(await list(cj.front.id))).toEqual(["cj-account", "cj-sku", "certificates", "delivery-times"]);
    expect(cjIds(await list(printful.front.id))).toEqual([]);
    const digital = await list(guide.id);
    expect(digital.kind).toBe("page");
    expect(digital.steps.some((s) => s.group === "run")).toBe(false);
    expect(digital.steps.map((s) => s.id)).not.toContain("popup");
  });

  it("agrees with the launch panel, step for step", async () => {
    const { front, product } = shop();
    await createShortLink({ slug: "hearth-lamp", productId: product.id, source: "tiktok" }, merchant);
    const entry = await list(front.id), panel = await launchStatus(merchant, entry.productId!);
    expect(panel.scope).toBe(front.id);
    expect(entry.steps.filter((s) => s.group === "sale").map((s) => [s.id, s.status === "done", s.detail])).toEqual(panel.steps.filter((s) => s.status !== "none").map((s) => [s.key, s.status === "done", s.text]));
    expect(step(entry, "link")!.status).toBe("done");
  });

  it("puts orders and payments first, and is never all clear while a step is open", async () => {
    const a = shop("Alpha"), b = shop("Beta");
    order(b.product.id);
    const lists = await storeChecklists(merchant);
    expect(lists.every((entry) => !entry.clear)).toBe(true);
    expect(lists[0].next!.blocking).toBe(true);
    const beta = lists.find((entry) => entry.id === b.front.id)!;
    expect(step(beta, "orders")).toMatchObject({ status: "open", blocking: true });
    expect(step(lists.find((entry) => entry.id === a.front.id)!, "orders")).toBeUndefined();
    // Live without a way to be paid stops sales on both.
    expect(step(beta, "payments")).toMatchObject({ status: "open", blocking: true });
  });

  it("keeps an order of a removed store in view", async () => {
    shop();
    order(randomUUID());
    expect(await list("other")).toMatchObject({ kind: "other", next: { id: "orders" } });
  });

  it("is all clear once every step is done, ticked or skipped", async () => {
    const { front } = shop();
    const now = new Date().toISOString();
    state.payment_connections.push({ id: randomUUID(), store_id: merchant, provider: "stripe", external_account_id: "acct_m", livemode: false, is_current: true, status: "connected", charges_enabled: true, payouts_enabled: true, country: "GB", requirements: [], created_at: now, updated_at: now });
    for (let entry = await list(front.id), i = 0; entry.next && i < 20; entry = await list(front.id), i++) {
      expect(entry.clear).toBe(false);
      expect(entry.next.manual, entry.next.id + ": " + entry.next.detail).toBeTruthy();
      expect((await post({ action: "tick", store: front.id, item: entry.next.id, on: true })).status).toBe(200);
    }
    expect(await list(front.id)).toMatchObject({ clear: true, next: null });
    expect((await post({ action: "tick", store: front.id, item: "link", on: false })).status).toBe(200);
    expect(await list(front.id)).toMatchObject({ clear: false, next: { id: "link" } });
  });
});

describe("ticks on the account", () => {
  it("only on the merchant's own stores, and only steps that are theirs to say", async () => {
    const { front } = shop(), theirs = seedStorefront(starterSite("Theirs", "catalog"), other);
    expect((await post({ action: "tick", store: theirs.id, item: "link", on: true })).status).toBe(404);
    expect((await post({ action: "tick", store: front.id, item: "payments", on: true })).status).toBe(400);
    expect((await post({ action: "tick", store: front.id, item: "link", on: true }, "https://evil.example")).status).toBe(403);
    expect((await GET(new Request(`http://localhost:3000/api/admin/checklist?store=${theirs.id}`))).status).toBe(404);
    jar.clear();
    expect((await post({ action: "tick", store: front.id, item: "link", on: true })).status).toBe(401);
    expect(state.checklist_ticks).toEqual([]);
  });

  it("a skip on one store leaves the others alone", async () => {
    const a = shop("Alpha"), b = shop("Beta");
    await post({ action: "tick", store: a.front.id, item: "link", on: true });
    expect(step(await list(a.front.id), "link")!.status).toBe("skipped");
    expect(step(await list(b.front.id), "link")!.status).toBe("open");
    expect((await launchStatus(merchant, a.product.id)).steps.find((s) => s.key === "link")!.skipped).toBe(true);
  });

  it("keeps PodStore's own items away from merchants", async () => {
    vi.stubEnv("OWNER_USER_ID", randomUUID());
    getUser.mockResolvedValue({ data: { user: { id: OWNER_ID, email: "merchant@example.com", email_confirmed_at: new Date().toISOString() } }, error: null });
    expect((await post({ action: "platform", item: "vercel", on: true })).status).toBe(403);
    expect((await post({ action: "import", ticks: { vercel: true } })).status).toBe(403);
    expect(state.checklist_ticks).toEqual([]);
  });
});
