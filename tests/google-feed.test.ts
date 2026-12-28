import { beforeEach, describe, expect, it } from "vitest";
import { resetFakes, seedPhysicalStore, seedStorefront, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import { GET as storeFeed } from "../app/feeds/stores/[file]/route";
import { GET as siteFeed } from "../app/feeds/sites/[file]/route";
import { GET as pinterestStoreFeed } from "../app/feeds/pinterest/stores/[file]/route";

const ask = (route: typeof storeFeed, file: string) => route(new Request("https://delivery.example.com/x"), { params: Promise.resolve({ file }) });

beforeEach(() => resetFakes());

describe("Google Shopping feeds", () => {
  it("answer only while the workspace has Search & SEO", async () => {
    seedPhysicalStore();
    expect((await ask(storeFeed, "glow-lamp.xml")).status).toBe(404);
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "seo" });
    const response = await ask(storeFeed, "glow-lamp.xml");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/xml");
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
  });

  it("keep answering at the first address with Google Merchant instead of Search & SEO", async () => {
    seedPhysicalStore();
    expect((await ask(storeFeed, "glow-lamp.xml")).status).toBe(404);
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "google_merchant" });
    expect((await ask(storeFeed, "glow-lamp.xml")).status).toBe(200);
  });
  it("serve a single-product store to Pinterest only with the Pinterest app", async () => {
    seedPhysicalStore();
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "seo" });
    expect((await ask(pinterestStoreFeed, "glow-lamp.xml")).status).toBe(404);
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "pinterest" });
    const response = await ask(pinterestStoreFeed, "glow-lamp.xml");
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("<g:id>");
  });

  it("list every option with its price, photo, brand, link and cheapest US shipping", async () => {
    seedPhysicalStore();
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "seo" });
    state.product_variants[1].compare_at_amount = 6900;
    const xml = await (await ask(storeFeed, "glow-lamp.xml")).text();
    expect(xml).toContain('<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">');
    expect(xml.match(/<item>/g)).toHaveLength(2);
    expect(xml).toContain("<title>Glow Lamp - Black</title>");
    expect(xml).toContain("<g:price>49.00 USD</g:price>");
    // A compare-at price is the regular price, and the selling price is the sale price.
    expect(xml).toContain("<g:price>69.00 USD</g:price>");
    expect(xml).toContain("<g:sale_price>54.00 USD</g:sale_price>");
    expect(xml).toContain("<g:color>White</g:color>");
    expect(xml).toContain("<g:item_group_id>glow-lamp</g:item_group_id>");
    expect(xml).toContain("<g:brand>Lumora Co.</g:brand>");
    expect(xml).toContain("<g:availability>in_stock</g:availability>");
    expect(xml).toMatch(/<link>https:\/\/delivery\.example\.com\/s\/glow\?variant=0b5e3c3e-6f4a-4f63-9a3c-1f0d3a1e2b01<\/link>/);
    expect(xml).toContain("media/black.webp</g:image_link>");
    expect(xml).toContain("media/a.webp</g:additional_image_link>");
    expect(xml).toContain("<g:country>US</g:country>\n        <g:price>0.00 USD</g:price>");
  });

  it("send each option's own supplier shipping where US delivery is priced live, and none when it isn't known", async () => {
    seedPhysicalStore();
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "seo" });
    const shipping = async () => (await (await ask(storeFeed, "glow-lamp.xml")).text()).match(/<g:shipping>[\s\S]*?<g:price>(.*?)<\/g:price>/g)?.map((entry) => entry.match(/<g:price>(.*?)</)![1]) ?? [];
    Object.assign(state.product_variants[0], { supplier_sku: "printful:1320", supplier_shipping: 858 });
    Object.assign(state.product_variants[1], { supplier_sku: "printful:1321", supplier_shipping: null });
    expect(await shipping()).toEqual(["0.00 USD", "0.00 USD"]);
    const store = state.stores.find((row) => row.id === STORE_ID)!;
    store.shipping_settings = { usLive: true };
    expect(await shipping()).toEqual(["8.58 USD"]);
    // An item no supplier ships still uses the store's own rate.
    Object.assign(state.product_variants[1], { supplier_sku: null, supplier_url: null });
    expect(await shipping()).toEqual(["8.58 USD", "0.00 USD"]);
  });

  it("leave out drafts, hidden stores, storefront products and unknown files", async () => {
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "seo" });
    seedPhysicalStore({ status: "draft" });
    expect((await ask(storeFeed, "glow-lamp.xml")).status).toBe(404);
    resetFakes();
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "seo" });
    const { product } = seedPhysicalStore();
    (product.page as Record<string, unknown>).seo = { hidden: true };
    expect(await (await ask(storeFeed, "glow-lamp.xml")).text()).not.toContain("<item>");
    expect((await ask(storeFeed, "../glow-lamp.xml")).status).toBe(404);
    expect((await ask(storeFeed, "glow-lamp.json")).status).toBe(404);
  });

  it("give a storefront its products, linked at its own address", async () => {
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "seo" });
    const site = { ...starterSite("Lumora", "catalog"), id: "3aacc3d6-21c6-4223-b0ff-f87918085caf" };
    seedPhysicalStore({ storefront_id: site.id });
    site.productIds = ["glow-lamp"];
    seedStorefront(site);
    const xml = await (await ask(siteFeed, `${site.id}.xml`)).text();
    expect(xml.match(/<item>/g)).toHaveLength(2);
    expect(xml).toContain("<g:brand>Lumora</g:brand>");
    expect(xml).toContain(`<link>https://delivery.example.com/sites/${site.id}/s/glow?variant=`);
    expect((await ask(siteFeed, "not-an-id.xml")).status).toBe(404);
  });

  it("leave out a storefront's products that aren't in its catalog", async () => {
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "seo" });
    const site = { ...starterSite("Lumora", "catalog"), id: "3aacc3d6-21c6-4223-b0ff-f87918085caf", productIds: [] };
    seedPhysicalStore({ storefront_id: site.id });
    seedStorefront(site);
    expect(await (await ask(siteFeed, `${site.id}.xml`)).text()).not.toContain("<item>");
  });
});
