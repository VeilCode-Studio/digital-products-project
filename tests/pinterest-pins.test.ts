import { beforeEach, describe, expect, it } from "vitest";
import { resetFakes, seedPhysicalStore, seedProduct, seedStorefront } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import { pinnableProducts } from "../lib/pinterest";

beforeEach(() => resetFakes());

describe("products a Pin can link to", () => {
  it("covers storefront products, single-product stores and digital products, each with the three designs", async () => {
    const site = { ...starterSite("Lumora", "catalog"), id: "3aacc3d6-21c6-4223-b0ff-f87918085caf" };
    const guide = seedProduct({ id: "planner-guide", slug: "planner-guide", name: "Planner guide" });
    seedPhysicalStore();
    site.productIds = [];
    seedStorefront(site);
    const products = await pinnableProducts(STORE_ID);
    const byId = Object.fromEntries(products.map((p) => [p.id, p]));
    expect(byId[guide.id]).toMatchObject({ kind: "digital", storefrontId: null, storefrontName: "Digital product" });
    expect(byId["glow-lamp"]).toMatchObject({ kind: "physical", storefrontId: null, storefrontName: "Single-product store" });
    for (const p of products) {
      expect(p.url).toMatch(/^https:\/\//);
      expect(p.images.filter((i) => i.label.startsWith("PodStore pin design")).length).toBe(3);
    }
  });

  it("names the storefront a digital product is listed on and links to its page there", async () => {
    const site = { ...starterSite("Lumora", "catalog"), id: "3aacc3d6-21c6-4223-b0ff-f87918085caf" };
    const guide = seedProduct({ id: "planner-guide", slug: "planner-guide", name: "Planner guide" });
    site.productIds = [guide.id];
    seedStorefront(site);
    const [entry] = (await pinnableProducts(STORE_ID)).filter((p) => p.id === guide.id);
    expect(entry).toMatchObject({ kind: "digital", storefrontId: site.id, storefrontName: "Lumora" });
    expect(entry.url).toBe(`https://delivery.example.com/sites/${site.id}/p/planner-guide`);
  });

  it("finds a storefront's physical products, linked at the storefront's address", async () => {
    const site = { ...starterSite("Lumora", "catalog"), id: "3aacc3d6-21c6-4223-b0ff-f87918085caf" };
    seedPhysicalStore({ storefront_id: site.id });
    site.productIds = ["glow-lamp"];
    seedStorefront(site);
    const [entry] = (await pinnableProducts(STORE_ID)).filter((p) => p.id === "glow-lamp");
    expect(entry).toMatchObject({ kind: "physical", storefrontId: site.id, storefrontName: "Lumora" });
    expect(entry.url).toBe(`https://delivery.example.com/sites/${site.id}/s/glow`);
  });

  it("leaves out drafts", async () => {
    seedProduct({ id: "draft-guide", slug: "draft-guide", status: "draft" });
    expect((await pinnableProducts(STORE_ID)).some((p) => p.id === "draft-guide")).toBe(false);
  });
});
