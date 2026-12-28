import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedStorefront, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import { createStore } from "../lib/manage-stores";
import { createShortLink } from "../lib/short-links";
import { launchStatus, publishSavedStorefront, type LaunchKey } from "../lib/launch";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }) }));
import { GET } from "../app/api/admin/launch/route";

const other = "5e46ab45-1909-4087-81f2-1004d7c46689";
let front: string, id: string;
beforeEach(async () => {
  resetFakes(); jar.clear();
  state.stores.push({ ...state.stores[0], id: other, owner_user_id: randomUUID(), name: "Other" });
  state.workspace_apps.length = 0;
  front = seedStorefront(starterSite("Hearth", "catalog")).id;
  state.storefronts.find((s) => s.id === front)!.site_published = null;
  id = (await createStore({ name: "Lamp", slug: "lamp", storefrontId: front }, STORE_ID)).id;
  const row = state.storefronts.find((s) => s.id === front)!;
  if (!row.site_draft!.productIds.includes(id)) row.site_draft!.productIds.push(id);
});
const step = async (key: LaunchKey, product = id) => (await launchStatus(STORE_ID, product)).steps.find((entry) => entry.key === key)!;
const install = (...keys: string[]) => state.workspace_apps.push(...keys.map((app_key) => ({ store_id: STORE_ID, app_key, installed_at: "", installed_by: null }) as never));

describe("get your first sale", () => {
  it("never says a product is live while its storefront hides it", async () => {
    const product = state.products.find((p) => p.id === id)!, row = state.storefronts.find((s) => s.id === front)!;
    expect((await launchStatus(STORE_ID, id)).state).toBe("draft");
    product.status = "published";
    expect(await launchStatus(STORE_ID, id)).toMatchObject({ state: "storefront_off", storefront: { id: front, name: "Hearth" } });
    row.site_published = { ...structuredClone(row.site_draft!), productIds: [] };
    expect((await launchStatus(STORE_ID, id)).state).toBe("storefront_update");
    row.site_published = structuredClone(row.site_draft);
    expect((await launchStatus(STORE_ID, id)).state).toBe("live");
  });

  it("offers each missing app, and opens each tool with the product chosen", async () => {
    expect((await launchStatus(STORE_ID, id)).steps.map((entry) => [entry.key, entry.status, entry.install])).toEqual([
      ["link", "todo", undefined], ["pin", "fix", "pinterest"], ["email", "fix", undefined], ["popup", "fix", "popups"], ["bag", "fix", "order_bump"], ["google", "fix", "google_merchant"],
    ]);
    install("pinterest", "popups", "order_bump", "google_merchant");
    state.product_variants.push({ id: randomUUID(), store_id: STORE_ID, product_id: id, options: {}, price_amount: 3900, active: true, position: 0 } as never);
    expect((await step("popup")).action!.href).toBe(`/admin/popups?product=${id}`);
    expect((await step("bag")).action!.href).toBe(`/admin/site/${front}?step=products&offer=${id}`);
    expect((await step("google")).action!.href).toBe(`/admin/google-merchant?tab=products&product=${id}`);
    expect((await step("link")).action!.href).toBe(`/admin/links?product=${id}`);
    expect(await step("pin")).toMatchObject({ status: "fix", text: expect.stringContaining("Connect") });
  });

  it("marks what is really done", async () => {
    install("popups", "order_bump");
    await createShortLink({ slug: "lamp", productId: id, source: "tiktok" }, STORE_ID);
    expect(await step("link")).toMatchObject({ status: "done", copy: expect.stringMatching(/\/lamp$/) });
    const row = state.storefronts.find((s) => s.id === front)!;
    row.site_draft!.bagOffer = { productId: id, headline: "" };
    expect((await step("bag")).status).toBe("todo");
    row.site_published = structuredClone(row.site_draft);
    expect((await step("bag")).status).toBe("done");
    const popup = { id: randomUUID(), store_id: STORE_ID, name: "New", status: "live", storefront_ids: [front], starts_at: null, ends_at: null, content: { productId: id }, rules: {} };
    state.popup_campaigns.push(popup as never);
    expect((await step("popup")).status).toBe("done");
    popup.ends_at = "2020-01-01T00:00:00Z" as never;
    expect((await step("popup")).status).toBe("todo");
  });

  it("keeps each merchant to their own products and storefronts", async () => {
    await expect(launchStatus(other, id)).rejects.toMatchObject({ status: 404 });
    await expect(publishSavedStorefront(other, state.stores[1].owner_user_id!, front)).rejects.toMatchObject({ status: 404 });
    expect(state.storefronts.find((s) => s.id === front)!.site_published).toBeNull();
    expect((await GET(new Request("https://pod.example/api/admin/launch?product=" + id))).status).toBe(401);
  });
});
