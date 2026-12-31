import { beforeEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { resetFakes, state, seedProduct, seedStorefront } from "./fakes";
import { starterSite } from "../lib/store-site";
import { STORE_ID } from "../lib/store-config";
import { siteDomainPath } from "../lib/site-domain-rules";
import { siteDomain, publicSiteUrl } from "../lib/site-domains";
import { shopperOrigin } from "../lib/domains";
import { proxy } from "../proxy";
beforeEach(() => {
  resetFakes();
  vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true");
  seedStorefront({ ...starterSite("Clay studio", "catalog"), id: STORE_ID });
  state.store_domains.push({
    id: randomUUID(),
    store_id: STORE_ID,
    product_id: null,
    storefront_id: STORE_ID,
    hostname: "claystudio.com",
    status: "active",
    verification: [],
    checked_at: null,
    created_at: new Date().toISOString(),
  });
});
it("routes a verified domain to the whole store and exposes no other tenant or management route", async () => {
  expect((await siteDomain("claystudio.com"))?.storeId).toBe(STORE_ID);
  expect(await publicSiteUrl(STORE_ID)).toBe("https://claystudio.com");
  for (const path of [
    "/",
    "/shop",
    "/collections/mugs",
    "/pages/our-story",
    "/p/studio-guide",
    "/s/ceramic-mug",
    "/privacy",
  ])
    expect(siteDomainPath(path, STORE_ID)).toContain(`/shops/${STORE_ID}`);
  for (const path of [
    "/admin/settings",
    "/api/admin/site",
    "/api/mcp",
    `/shops/${randomUUID()}/shop`,
    "/oauth/authorize",
  ])
    expect(siteDomainPath(path, STORE_ID)).toBeNull();
  const published = state.storefronts[0].site_published as ReturnType<typeof starterSite>;
  state.storefronts[0].site_published = { ...published, collections: [{ id: "mugs", slug: "mugs", name: "Mugs", description: "", productIds: [] }] } as never;
  const response = await proxy(
    new NextRequest("https://claystudio.com/collections/mugs"),
  );
  expect(response.headers.get("x-middleware-rewrite")).toBe(
    `https://claystudio.com/shops/${STORE_ID}/collections/mugs`,
  );
});
it("never activates an unpublished site or pending domain", async () => {
  state.storefronts[0].site_published = null;
  expect(await siteDomain("claystudio.com")).toBeNull();
  expect(await publicSiteUrl(STORE_ID)).toContain(`/sites/${STORE_ID}`);
  state.storefronts[0].site_published = {
    ...starterSite("Studio", "catalog"),
    id: STORE_ID,
  };
  state.store_domains[0].status = "pending";
  expect(await siteDomain("claystudio.com")).toBeNull();
});
it("says the store isn't there once its storefront is deleted, rather than failing", async () => {
  state.storefronts[0].deleted_at = new Date().toISOString();
  expect(await siteDomain("claystudio.com")).toBeNull();
  const response = await proxy(new NextRequest("https://claystudio.com/"));
  expect(response.status).toBe(404);
  expect(await response.text()).toBe("Store not found");
});
it("accepts shopper actions only for products owned by the domain's store", async () => {
  const own = seedProduct({ storefront_id: STORE_ID }),
    foreign = seedProduct({ store_id: randomUUID() });
  state.storefronts[0].site_published!.productIds = [own.id];
  await expect(
    shopperOrigin(
      new Request("https://claystudio.com/api/checkout", {
        headers: { origin: "https://claystudio.com" },
      }),
      own.id,
    ),
  ).resolves.toBeUndefined();
  await expect(
    shopperOrigin(
      new Request("https://claystudio.com/api/checkout", {
        headers: { origin: "https://claystudio.com" },
      }),
      foreign.id,
    ),
  ).rejects.toMatchObject({ status: 404 });
  await expect(
    shopperOrigin(
      new Request("https://claystudio.com/api/checkout", {
        headers: { origin: "https://untrusted.com" },
      }),
      own.id,
    ),
  ).rejects.toMatchObject({ status: 403 });
});
it("keeps catalog product links inside their store instead of redirecting to a standalone product domain", async () => {
  const product = seedProduct({ storefront_id: STORE_ID });
  state.store_domains.push({
    id: randomUUID(),
    store_id: STORE_ID,
    product_id: product.id,
    hostname: "oneproduct.com",
    status: "active",
    verification: [],
    checked_at: null,
    created_at: new Date().toISOString(),
  });
  const result = await proxy(
    new NextRequest(
      `https://delivery.example.com/shops/${STORE_ID}/p/${product.slug}`,
    ),
  );
  expect(result.headers.get("location")).toBe(
    `https://delivery.example.com/sites/${STORE_ID}/p/${product.slug}`,
  );
  const clean = await proxy(
    new NextRequest(`https://claystudio.com/shops/${STORE_ID}/shop`),
  );
  expect(clean.headers.get("location")).toBe("https://claystudio.com/shop");
});
