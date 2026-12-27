import { beforeEach, expect, it, vi } from "vitest";
import { randomUUID, createHash } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import {
  OWNER_ID,
  resetFakes,
  state,
  seedProduct,
  seedStorefront,
  sessionsCreate,
} from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { starterSite, productsForSite } from "../lib/store-site";
import {
  createStorefront,
  listStorefronts,
  loadSiteEditor,
  resolveStorefront,
  saveStoreSite,
  manageStoreSite,
} from "../lib/storefronts";
import { listProducts, getPublishedProductById } from "../lib/catalog";
import { siteProducts } from "../lib/site-products";
import { assistantSitePreview } from "../lib/mcp/storefronts";
import { createStore } from "../lib/manage-stores";
import { createDigitalDraft } from "../lib/mcp/digital";
import { startCartCheckout } from "../lib/cart-checkout";
import {
  createStorefrontPreview,
  resolveStorefrontPreview,
  revokeStorefrontPreviews,
} from "../lib/storefront-previews";
import { SiteShop } from "../components/catalog/site-view";
import SharedPreview from "../app/preview/storefront/[token]/[[...path]]/page";
import { proxy } from "../proxy";
vi.mock("next/navigation", () => ({ usePathname: () => "/",
  notFound: () => {
    throw Error("Not found");
  },
  useRouter: () => ({ push() {}, refresh() {} }),
}));
beforeEach(() => resetFakes());
it("creates independent storefronts and requires an explicit choice when several exist", async () => {
  const a = await createStorefront(STORE_ID, OWNER_ID, {
      name: "First brand",
      mode: "catalog",
    }),
    b = await createStorefront(STORE_ID, OWNER_ID, {
      name: "Second brand",
      mode: "spotlight",
    });
  expect(a.id).not.toBe(b.id);
  expect(await listStorefronts(STORE_ID)).toHaveLength(2);
  expect((await loadSiteEditor(STORE_ID, a.id)).site.name).toBe("First brand");
  await expect(
    resolveStorefront(STORE_ID, undefined, true),
  ).rejects.toMatchObject({ status: 409 });
  await expect(loadSiteEditor(randomUUID(), a.id)).rejects.toBeInstanceOf(
    Error,
  );
  await expect(
    createStorefront(STORE_ID, randomUUID(), {
      name: "Intruder",
      mode: "catalog",
    }),
  ).rejects.toMatchObject({ status: 403 });
});
it("exposes exactly seven selected products out of fifteen on shop, collections and assistant previews", async () => {
  const all = Array.from({ length: 15 }, (_, i) =>
    seedProduct({ slug: `item-${i}`, name: `Item ${i}` }),
  );
  const site = {
    ...starterSite("Seven only", "catalog"),
    productIds: all.slice(0, 7).map((p) => p.id),
    featuredIds: [all[0].id],
    collections: [
      {
        id: "chosen",
        slug: "chosen",
        name: "Chosen",
        description: "",
        productIds: all.slice(0, 3).map((p) => p.id),
      },
    ],
  };
  const f = seedStorefront(site),
    products = await siteProducts(
      STORE_ID,
      true,
      `/sites/${f.id}`,
      f.site_published!,
    );
  expect(products).toHaveLength(7);
  expect(await listProducts(true)).toHaveLength(8);
  expect(
    productsForSite(f.site_published!, await siteProducts(STORE_ID, false)),
  ).toHaveLength(7);
  const shop = renderToStaticMarkup(
    <SiteShop
      site={site}
      products={await siteProducts(STORE_ID, false)}
      preview
    />,
  );
  expect(shop).toContain("7 products");
  expect(shop).not.toContain("Item 14");
  const collection = renderToStaticMarkup(
    <SiteShop site={site} products={products} collection="chosen" preview />,
  );
  expect(collection).toContain("3 products");
  expect(
    (await assistantSitePreview(STORE_ID, "draft", f.id)).products,
  ).toHaveLength(7);
});
it("catalog products created through either editor service stay assigned and outside standalone lists", async () => {
  const merchant = randomUUID(),
    owner = randomUUID();
  state.stores.push({ ...state.stores[0], id: merchant, owner_user_id: owner });
  const f = await createStorefront(merchant, owner, {
    name: "Catalog",
    mode: "catalog",
  });
  const p = await createStore(
    { name: "Catalog mug", slug: "catalog-mug", storefrontId: f.id },
    merchant,
  );
  const d = await createDigitalDraft(
    {
      name: "Catalog guide",
      slug: "catalog-guide",
      price: 1900,
      storefrontId: f.id,
    },
    undefined,
    merchant,
  );
  const editor = await loadSiteEditor(merchant, f.id);
  expect(editor.site.productIds).toEqual(expect.arrayContaining([p.id, d.id]));
  expect(editor.revision).toBe(2);
  expect(state.products.filter((p) => !p.storefront_id)).toHaveLength(0);
  expect(editor.products.every((p) => p.storefrontId === f.id)).toBe(true);
  await expect(
    createStore(
      { name: "Foreign item", slug: "foreign-item", storefrontId: f.id },
      STORE_ID,
    ),
  ).rejects.toMatchObject({ status: 404 });
});
it("rejects cross-storefront claims, stale saves and collection products outside membership", async () => {
  const p = seedProduct(),
    q = seedProduct({ slug: "other" }),
    a = seedStorefront({
      ...starterSite("One", "catalog"),
      productIds: [p.id],
    }),
    b = seedStorefront(starterSite("Two", "catalog"));
  await expect(
    saveStoreSite(STORE_ID, OWNER_ID, {
      storefrontId: b.id,
      revision: 0,
      site: { ...b.site_draft, productIds: [p.id] },
    }),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    saveStoreSite(STORE_ID, OWNER_ID, {
      storefrontId: a.id,
      revision: 0,
      site: { ...a.site_draft, featuredIds: [q.id] },
    }),
  ).rejects.toMatchObject({ status: 400 });
  await saveStoreSite(STORE_ID, OWNER_ID, {
    storefrontId: a.id,
    revision: 0,
    site: a.site_draft,
  });
  await expect(
    saveStoreSite(STORE_ID, OWNER_ID, {
      storefrontId: a.id,
      revision: 0,
      site: a.site_draft,
    }),
  ).rejects.toMatchObject({ status: 409 });
});
it("scopes checkout and retry identity to the storefront even within one workspace", async () => {
  const p = seedProduct(),
    q = seedProduct({ slug: "second" }),
    outside = seedProduct({ slug: "outside" });
  const a = seedStorefront({
      ...starterSite("One", "catalog"),
      productIds: [p.id],
    }),
    b = seedStorefront({
      ...starterSite("Two", "catalog"),
      productIds: [q.id],
    });
  const item = (id: string) => [
    { productId: id, variantId: null, quantity: 1 },
  ];
  await expect(
    startCartCheckout(STORE_ID, randomUUID(), item(q.id), a.id),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    startCartCheckout(STORE_ID, randomUUID(), item(outside.id), a.id),
  ).rejects.toMatchObject({ status: 409 });
  expect(sessionsCreate).not.toHaveBeenCalled();
  const id = randomUUID();
  await startCartCheckout(STORE_ID, id, item(p.id), a.id);
  expect(state.checkouts[0].cart_snapshot?.storefrontId).toBe(a.id);
  expect(sessionsCreate).toHaveBeenCalledWith(
    expect.objectContaining({
      metadata: expect.objectContaining({ storefront_id: a.id }),
    }),
    expect.anything(),
  );
  await expect(
    startCartCheckout(STORE_ID, id, item(q.id), b.id),
  ).rejects.toMatchObject({ status: 409 });
});
it("blocks unpublished, removed and deleted catalog items from public assets and payments", async () => {
  const p = seedProduct(),
    f = seedStorefront(
      { ...starterSite("Private", "catalog"), productIds: [p.id] },
      STORE_ID,
      false,
    );
  expect(await getPublishedProductById(p.id)).toBeNull();
  f.site_published = f.site_draft;
  expect((await getPublishedProductById(p.id))?.id).toBe(p.id);
  f.site_published = { ...f.site_draft!, productIds: [] };
  expect(await listProducts(true, undefined, STORE_ID, f.id)).toEqual([]);
  expect(await getPublishedProductById(p.id)).toBeNull();
  f.site_published = f.site_draft;
  f.deleted_at = new Date().toISOString();
  expect(await getPublishedProductById(p.id)).toBeNull();
});
it("shares an anonymous draft preview with only member presentation data and revokes or expires access", async () => {
  const p = seedProduct({
      status: "draft",
      cover_path: `${STORE_ID}/private-cover.png`,
    }),
    outside = seedProduct({ slug: "outside", name: "Unrelated product" }),
    f = seedStorefront(
      { ...starterSite("Private brand", "catalog"), productIds: [p.id] },
      STORE_ID,
      false,
    );
  const grant = await createStorefrontPreview(STORE_ID, OWNER_ID, f.id),
    token = grant.url.split("/").pop()!;
  expect(state.storefront_preview_links[0].token_hash).toBe(
    createHash("sha256").update(token).digest("hex"),
  );
  expect(JSON.stringify(state.storefront_preview_links)).not.toContain(token);
  const result = await resolveStorefrontPreview(token);
  expect(result?.storefront_id).toBe(f.id);
  const origin = "https://delivery.example.com";
  expect(
    (await proxy(new NextRequest(`${origin}/preview/storefront/${token}/shop`)))
      .status,
  ).toBe(200);
  expect(
    (
      await proxy(
        new NextRequest(
          `${origin}/preview/storefront/${token}/collections/missing`,
        ),
      )
    ).status,
  ).toBe(404);
  const html = renderToStaticMarkup(
    await SharedPreview({ params: Promise.resolve({ token, path: ["shop"] }), searchParams: Promise.resolve({}) }),
  );
  expect(html).toContain(p.name);
  expect(html).not.toContain(outside.name);
  // Draft previews have a working bag, but checkout stays off.
  expect(html).toContain("checkout is off");
  expect(html).toContain("Add to bag");
  expect(html).not.toContain("file.pdf");
  await expect(
    SharedPreview({
      params: Promise.resolve({ token, path: ["collections", "unknown"] }),
      searchParams: Promise.resolve({}),
    }),
  ).rejects.toThrow("Not found");
  expect(await resolveStorefrontPreview("invalid")).toBeNull();
  await revokeStorefrontPreviews(STORE_ID, OWNER_ID, f.id);
  expect(await resolveStorefrontPreview(token)).toBeNull();
  expect(
    (await proxy(new NextRequest(`${origin}/preview/storefront/${token}/shop`)))
      .status,
  ).toBe(404);
  const next = await createStorefrontPreview(STORE_ID, OWNER_ID, f.id);
  state.storefront_preview_links[1].expires_at = new Date(
    Date.now() - 1000,
  ).toISOString();
  expect(await resolveStorefrontPreview(next.url.split("/").pop()!)).toBeNull();
});
it("routes canonical sites independently and rejects another catalog or standalone slug", async () => {
  const p = seedProduct(),
    q = seedProduct({ slug: "other" }),
    standalone = seedProduct({ slug: "standalone" }),
    a = seedStorefront({
      ...starterSite("One", "catalog"),
      productIds: [p.id],
    }),
    b = seedStorefront({
      ...starterSite("Two", "catalog"),
      productIds: [q.id],
    });
  const origin = "https://delivery.example.com";
  const route = await proxy(
    new NextRequest(`${origin}/sites/${a.id}/p/${p.slug}`, {
      headers: { "x-veilcode-storefront-id": b.id },
    }),
  );
  expect(route.headers.get("x-middleware-rewrite")).toBe(
    `${origin}/shops/${STORE_ID}/p/${p.slug}`,
  );
  expect(
    route.headers.get("x-middleware-request-x-veilcode-storefront-id"),
  ).toBe(a.id);
  for (const item of [q, standalone])
    expect(
      (await proxy(new NextRequest(`${origin}/sites/${a.id}/p/${item.slug}`)))
        .status,
    ).toBe(404);
  expect(
    (await proxy(new NextRequest(`${origin}/sites/${b.id}/p/${q.slug}`)))
      .status,
  ).toBe(200);
  a.site_published = null;
  expect(
    (await proxy(new NextRequest(`${origin}/sites/${a.id}/shop`))).status,
  ).toBe(404);
  const preview = await proxy(
    new NextRequest(`${origin}/preview/storefront/${"a".repeat(43)}`),
  );
  expect(preview.headers.get("Cache-Control")).toContain("no-store");
  expect(preview.headers.get("X-Robots-Tag")).toContain("noindex");
});
it("deleting one storefront removes its preview without changing another brand or historical product records", async () => {
  const p = seedProduct(),
    a = seedStorefront({
      ...starterSite("One", "catalog"),
      productIds: [p.id],
    }),
    b = seedStorefront(starterSite("Two", "catalog"));
  const preview = await createStorefrontPreview(STORE_ID, OWNER_ID, a.id);
  await manageStoreSite(STORE_ID, OWNER_ID, {
    action: "delete",
    storefrontId: a.id,
    revision: 0,
    confirm_name: "One",
  });
  expect((await listStorefronts(STORE_ID)).map((f) => f.id)).toEqual([b.id]);
  expect(state.products[0].id).toBe(p.id);
  expect(
    await resolveStorefrontPreview(preview.url.split("/").pop()!),
  ).toBeNull();
});
