import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedPhysicalStore, seedStorefront, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import { adsTracking } from "../lib/ads-tracking";

beforeEach(() => { resetFakes(); vi.stubEnv("PINTEREST_APP_ID", ""); });
afterEach(() => vi.unstubAllEnvs());

describe("ads tracking across storefronts and stores", () => {
  it("reads each store's pixels and shows which channels don't apply where", async () => {
    seedPhysicalStore({ brand: { name: "Glow", tiktokPixelId: "C4ABCD1234EFGH5678IJ", metaPixelId: null } });
    const site = { ...starterSite("Lumora", "catalog"), id: "3aacc3d6-21c6-4223-b0ff-f87918085caf" };
    seedStorefront(site);
    const { sites, channels } = await adsTracking(STORE_ID);
    const store = sites.find((s) => s.kind === "store")!;
    expect(store.name).toBe("Glow");
    expect(store.channels.tiktok).toMatchObject({ state: expect.stringMatching(/browser|server/), href: "/admin/products/glow-lamp#brand" });
    expect(store.channels.meta.state).toBe("off");
    expect(store.channels.pinterest.state).toBe("none");
    const storefront = sites.find((s) => s.kind === "storefront")!;
    expect(storefront.channels.tiktok.state).toBe("none");
    expect(channels.find((c) => c.key === "tiktok")).toMatchObject({ on: 1, of: 1 });
    expect(channels.find((c) => c.key === "meta")).toMatchObject({ on: 0, of: 1 });
  });

  it("offers the Google feed once Search & SEO is installed and the store is published", async () => {
    seedPhysicalStore({ status: "published" });
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "seo" });
    const { sites } = await adsTracking(STORE_ID);
    expect(sites[0].channels.google).toMatchObject({ state: "server", href: "/feeds/stores/glow-lamp.xml", external: true });
  });
});
