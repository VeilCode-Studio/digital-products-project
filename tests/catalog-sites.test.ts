import { beforeEach, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  starterSite,
  parseStoreSite,
  generateSiteLook,
  updateSiteDraft,
  parseSiteLook,
  siteLink,
} from "../lib/store-site";
import { saveStoreSite, siteProducts, publishedSite } from "../lib/store-sites";
import { OWNER_ID, resetFakes, state, seedProduct } from "./fakes";
import { STORE_ID } from "../lib/store-config";
beforeEach(() => {
  resetFakes();
});
it("treats missing and unpublished storefronts as unavailable while preserving database errors", async () => {
  expect(await publishedSite(randomUUID())).toBeNull();
  expect(await publishedSite(STORE_ID)).toBeNull();
  state.dbError = true;
  await expect(publishedSite(STORE_ID)).rejects.toThrow(
    "Your storefronts could not be loaded.",
  );
});
it("composes reproducible and varied accessible directions from the merchant brief", () => {
  const looks = new Set();
  for (let seed = 0; seed < 100; seed++) {
    const look = generateSiteLook("A pottery studio in the countryside", seed);
    expect(parseSiteLook(look)).toEqual(look);
    looks.add(JSON.stringify(look));
  }
  expect(looks.size).toBeGreaterThan(50);
  expect(generateSiteLook("Studio", 3)).toEqual(generateSiteLook("Studio", 3));
  expect(generateSiteLook("Skincare", 3)).not.toEqual(
    generateSiteLook("Studio", 3),
  );
});
it("validates custom looks and rejects CSS injection, unreadable colors, invalid routes and duplicates", () => {
  const site = starterSite("Clay studio", "catalog");
  expect(parseStoreSite(site)).toEqual(site);
  expect(() =>
    parseSiteLook({ ...site.look, accent: "url(javascript:alert(1))" }),
  ).toThrow("color");
  expect(() =>
    parseSiteLook({ ...site.look, text: site.look.background }),
  ).toThrow("contrast");
  expect(() => parseSiteLook({ ...site.look, columns: "3" })).toThrow(
    "valid type",
  );
  expect(() =>
    parseStoreSite({
      ...site,
      navigation: [{ label: "Bad", target: "javascript:alert(1)" }],
    }),
  ).toThrow("missing");
  const collection = {
    id: "ceramics",
    slug: "ceramics",
    name: "Ceramics",
    description: "",
    productIds: [],
  };
  expect(() =>
    parseStoreSite({ ...site, collections: [collection, collection] }),
  ).toThrow("unique");
});
it("saves drafts separately, publishes only through readiness checks, and rejects lost updates", async () => {
  const p = seedProduct();
  const site = {
    ...starterSite("Clay studio", "catalog"),
    productIds: [p.id],
    featuredIds: [p.id],
  };
  await saveStoreSite(STORE_ID, OWNER_ID, {
    action: "save",
    revision: 0,
    site,
  });
  expect(state.stores[0].site_draft?.name).toBe("Clay studio");
  expect(await publishedSite(STORE_ID)).toBeNull();
  await expect(
    saveStoreSite(STORE_ID, OWNER_ID, { action: "save", revision: 0, site }),
  ).rejects.toMatchObject({ status: 409 });
  await saveStoreSite(STORE_ID, OWNER_ID, {
    action: "publish",
    revision: 1,
    site,
  });
  expect((await publishedSite(STORE_ID))?.name).toBe("Clay studio");
  await saveStoreSite(STORE_ID, OWNER_ID, {
    action: "save",
    revision: 2,
    site: { ...site, name: "Private rename" },
  });
  expect((await publishedSite(STORE_ID))?.name).toBe("Clay studio");
});
it("never selects another workspace's products or writes another owner's site", async () => {
  const p = seedProduct({ store_id: randomUUID() });
  const site = { ...starterSite("Studio", "catalog"), featuredIds: [p.id] };
  await expect(
    saveStoreSite(STORE_ID, OWNER_ID, { action: "save", revision: 0, site }),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    saveStoreSite(STORE_ID, randomUUID(), {
      action: "save",
      revision: 0,
      site: starterSite("Studio", "catalog"),
    }),
  ).rejects.toMatchObject({ status: 403 });
});
it("refuses to publish an empty or unconnected merchant store", async () => {
  const site = starterSite("Studio", "spotlight");
  await expect(
    saveStoreSite(STORE_ID, OWNER_ID, { action: "publish", revision: 0, site }),
  ).rejects.toThrow("at least one");
  const merchant = randomUUID();
  state.stores.push({
    ...state.stores[0],
    id: merchant,
    owner_user_id: randomUUID(),
  });
  const product = seedProduct({ store_id: merchant });
  await expect(
    saveStoreSite(merchant, state.stores[1].owner_user_id!, {
      action: "publish",
      revision: 0,
      site: { ...starterSite("Studio", "catalog"), productIds: [product.id] },
    }),
  ).rejects.toThrow("Connect Stripe");
});
it("returns only public presentation fields and tenant-specific URLs", async () => {
  seedProduct({ status: "draft", name: "Private draft" });
  const p = seedProduct({ name: "Public product" });
  const list = await siteProducts(STORE_ID);
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({
    id: p.id,
    href: `/shops/${STORE_ID}/p/${p.slug}`,
  });
  expect(JSON.stringify(list)).not.toMatch(
    /storage_path|supplier_|stripe_|download_filename/,
  );
});
it("builds navigation exclusively from internal configured pages and collections", () => {
  const site = starterSite("Studio", "catalog");
  site.collections = [
    {
      id: "mugs",
      slug: "coffee-mugs",
      name: "Mugs",
      description: "",
      productIds: [],
    },
  ];
  site.pages = [
    { id: "about", slug: "our-story", title: "Our story", body: "" },
  ];
  expect(siteLink("collection:mugs", site, "/shops/test")).toBe(
    "/shops/test/collections/coffee-mugs",
  );
  expect(siteLink("page:about", site, "/shops/test")).toBe(
    "/shops/test/pages/our-story",
  );
});

it("updates automatic starter copy when the brand changes and preserves custom copy", () => {
  const site = starterSite("Original", "catalog", "A digital studio");
  const next = updateSiteDraft(site, {
    name: "Fieldwork",
    description: "Useful tools",
  });
  expect(next.sections[0]).toMatchObject({
    title: "Discover Fieldwork.",
    text: "Useful tools",
  });
  next.sections[0].title = "A considered working day.";
  next.sections[0].text = "Custom words";
  expect(
    updateSiteDraft(next, {
      name: "Another name",
      description: "New description",
    }).sections[0],
  ).toMatchObject({ title: "A considered working day.", text: "Custom words" });
});
