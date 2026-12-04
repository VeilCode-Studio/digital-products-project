import { beforeEach, describe, expect, it } from "vitest";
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
import { OWNER_ID, resetFakes, state, seedProduct, seedPhysicalStore } from "./fakes";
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

describe("publishing a storefront puts its products on sale", () => {
  const publishWith = (ids: string[], extra: Record<string, unknown> = {}) =>
    saveStoreSite(STORE_ID, OWNER_ID, {
      action: "publish",
      revision: 0,
      site: { ...starterSite("Morrow", "catalog"), productIds: ids, ...extra },
    });

  it("publishes draft products that are ready, with no separate Publish for each", async () => {
    const tee = seedProduct({ status: "draft", slug: "tee", name: "Tee" });
    const result = await publishWith([tee.id]);
    expect(result.held).toEqual([]);
    expect(state.products.find((p) => p.id === tee.id)).toMatchObject({ status: "published", storefront_id: result.id });
    expect((await publishedSite(STORE_ID))?.productIds).toEqual([tee.id]);
  });

  it("runs a shipped product through its own store checks", async () => {
    const { product } = seedPhysicalStore({ status: "draft" });
    const ready = seedProduct({ status: "draft", slug: "ready", name: "Ready", stripe_product_id: null, stripe_price_id: null });
    const result = await publishWith([product.id, ready.id]);
    // The seeded lamp has no usable shipping profile, so it waits; the digital product goes on sale.
    expect(result.held).toEqual([{ id: product.id, name: "Glow Lamp", reason: expect.stringMatching(/shipping profile/i), href: `/admin/products/${product.id}#shipping` }]);
    expect(state.products.find((p) => p.id === product.id)?.status).toBe("draft");
  });

  it("publishes a shipped product in a workspace with more shipping profiles than one save allows", async () => {
    const { product } = seedPhysicalStore({ status: "draft" });
    for (let i = 0; i < 12; i++)
      state.shipping_profiles.push({ id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, store_id: STORE_ID, name: `Profile ${i}`, created_at: new Date().toISOString() });
    const result = await publishWith([product.id]).catch((error) => ({ held: error.details?.held ?? [] }));
    expect(result.held.map((item: { reason: string }) => item.reason).join(" ")).not.toMatch(/Too many shipping profiles/);
    const { editableStore } = await import("../lib/mcp/stores");
    const opened = await editableStore(product.id, STORE_ID);
    expect(opened.document.profiles.length).toBeLessThanOrEqual(1);
    expect(opened.otherProfiles.length).toBeGreaterThanOrEqual(12);
  });

  it("accepts variant photos and the workspace's support email for a storefront product", async () => {
    const { product } = seedPhysicalStore({
      status: "draft",
      brand: { name: "Morrow" },
      page: { version: 1, sections: [{ id: "hero", type: "hero", data: { headline: "Bag", media: [] } }] },
      shipping_profile_id: "00000000-0000-4000-8000-0000000000aa",
    });
    state.shipping_profiles.push({ id: "00000000-0000-4000-8000-0000000000aa", store_id: STORE_ID, name: "Standard", created_at: new Date().toISOString() });
    for (const rate of state.shipping_rates) rate.profile_id = "00000000-0000-4000-8000-0000000000aa";
    const result = await publishWith([product.id]);
    expect(result.held).toEqual([]);
    expect(state.products.find((p) => p.id === product.id)?.status).toBe("published");
  });

  it("keeps a product that isn't ready hidden and says what it needs, while the rest go live", async () => {
    const ready = seedProduct({ status: "draft", slug: "ready", name: "Ready", stripe_product_id: null, stripe_price_id: null });
    const unfinished = seedProduct({ status: "draft", slug: "unfinished", name: "Unfinished", storage_path: null, download_filename: null });
    const result = await publishWith([ready.id, unfinished.id]);
    expect(result.held).toEqual([{ id: unfinished.id, name: "Unfinished", reason: expect.stringContaining("downloadable file"), href: `/admin/products/${unfinished.id}` }]);
    expect(state.products.find((p) => p.id === unfinished.id)?.status).toBe("draft");
    expect(state.products.find((p) => p.id === ready.id)?.status).toBe("published");
  });

  it("refuses to open when no product is ready, or the hero isn't, naming the reason", async () => {
    const unfinished = seedProduct({ status: "draft", slug: "unfinished", name: "Unfinished", storage_path: null, download_filename: null });
    await expect(publishWith([unfinished.id])).rejects.toMatchObject({
      message: expect.stringMatching(/Unfinished isn't ready to sell yet: .*downloadable file/),
      details: { held: [expect.objectContaining({ name: "Unfinished", href: `/admin/products/${unfinished.id}` })] },
    });
    expect(await publishedSite(STORE_ID)).toBeNull();
    const ready = seedProduct({ status: "draft", slug: "ready", name: "Ready", stripe_product_id: null, stripe_price_id: null });
    await expect(
      saveStoreSite(STORE_ID, OWNER_ID, {
        action: "publish",
        revision: 0,
        site: { ...starterSite("Morrow", "spotlight"), productIds: [ready.id, unfinished.id], heroProductId: unfinished.id },
      }),
    ).rejects.toThrow(/hero product isn't ready/);
  });
});

describe("where each publish problem is fixed", () => {
  it("links a shipped product's problem to the editor tab that fixes it", async () => {
    const { fixHref } = await import("../lib/storefront-publish");
    const lamp = { id: "lamp", kind: "physical" as const };
    expect(fixHref(lamp, "Store policies: add the seller name.")).toBe("/admin/products/lamp#policies");
    expect(fixHref(lamp, "Add at least one active US shipping rate.")).toBe("/admin/products/lamp#shipping");
    expect(fixHref(lamp, "Add a support email to the store brand.")).toBe("/admin/products/lamp#brand");
    expect(fixHref(lamp, "Add at least one active variant with a price.")).toBe("/admin/products/lamp#product");
    expect(fixHref(lamp, "Something else")).toBe("/admin/products/lamp#publish");
    expect(fixHref({ id: "kit", kind: "digital" }, "To publish, add a description.")).toBe("/admin/products/kit");
  });
});
