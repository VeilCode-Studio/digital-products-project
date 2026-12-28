import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedPhysicalStore, seedStorefront, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import { adsTracking } from "../lib/ads-tracking";
import { saveStorefrontPixel, storefrontPixels } from "../lib/storefront-pixels";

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
    expect(storefront.channels.tiktok).toMatchObject({ state: "off", edit: { storefrontId: site.id, channel: "tiktok", pixelId: null } });
    expect(channels.find((c) => c.key === "tiktok")).toMatchObject({ on: 1, of: 2 });
    expect(channels.find((c) => c.key === "meta")).toMatchObject({ on: 0, of: 2 });
  });

  it("sends a single-product store to Google Merchant for its feed, the one place it's set up", async () => {
    seedPhysicalStore({ status: "published" });
    const href = "/admin/google-merchant?shop=glow-lamp";
    expect((await adsTracking(STORE_ID)).sites[0].channels.google).toMatchObject({ state: "off", href });
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "google_merchant" });
    expect((await adsTracking(STORE_ID)).sites[0].channels.google).toMatchObject({ state: "partial", label: "Feed ready", href });
  });

  it("saves, validates and clears a storefront's pixels, only in its own workspace", async () => {
    const site = { ...starterSite("Lumora", "catalog"), id: "3aacc3d6-21c6-4223-b0ff-f87918085caf" };
    seedStorefront(site);
    await expect(saveStorefrontPixel({ storefrontId: site.id, channel: "tiktok", pixelId: "c4abcd1234efgh5678ij" }, STORE_ID)).resolves.toEqual({ pixelId: "C4ABCD1234EFGH5678IJ" });
    await saveStorefrontPixel({ storefrontId: site.id, channel: "meta", pixelId: "1234 5678 9012 3456" }, STORE_ID);
    expect(await storefrontPixels(STORE_ID, site.id)).toEqual({ tiktokPixelId: "C4ABCD1234EFGH5678IJ", metaPixelId: "1234567890123456" });
    await expect(saveStorefrontPixel({ storefrontId: site.id, channel: "meta", pixelId: "abc" }, STORE_ID)).rejects.toThrow("Meta pixel ID");
    await expect(saveStorefrontPixel({ storefrontId: site.id, channel: "tiktok", pixelId: "C4ABCD1234EFGH5678IJ" }, "c0ffee00-0000-4000-8000-000000000000")).rejects.toThrow("Storefront not found");
    await saveStorefrontPixel({ storefrontId: site.id, channel: "tiktok", pixelId: "" }, STORE_ID);
    const { sites } = await adsTracking(STORE_ID);
    expect(sites[0].channels.tiktok.state).toBe("off");
    expect(sites[0].channels.meta).toMatchObject({ state: "browser", edit: { pixelId: "1234567890123456" } });
  });
});
