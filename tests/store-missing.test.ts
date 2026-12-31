import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedPhysicalStore, seedProduct, seedStorefront, state } from "./fakes";
import { proxy } from "../proxy";
import { MISSING_HEADER, readMissing } from "../lib/store-missing";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";

const APP = "https://delivery.example.com", OWN = "https://claystudio.com";
const other = "5e46ab45-1909-4087-81f2-1004d7c46689";
let front: ReturnType<typeof seedStorefront>;
const go = async (url: string, headers: Record<string, string> = {}) => {
  const response = await proxy(new NextRequest(url, { headers }));
  return { status: response.status, to: response.headers.get("x-middleware-rewrite") ?? response.headers.get("location"), store: response.headers.get(`x-middleware-request-${MISSING_HEADER}`), front: response.headers.get("x-middleware-request-x-veilcode-storefront-id") };
};
const missing = { status: 404, to: expect.stringMatching(/\/page-not-found\/store$/), store: STORE_ID };
const domain = (hostname: string, storefront_id: string | null, product_id: string | null) => state.store_domains.push({ id: randomUUID(), store_id: STORE_ID, product_id, storefront_id, hostname, status: "active", verification: [], checked_at: null, created_at: new Date().toISOString() });

beforeEach(() => {
  resetFakes(); vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true");
  const kit = seedProduct({ slug: "kit" }), draft = seedProduct({ slug: "soon", status: "draft" });
  front = seedStorefront({ ...starterSite("Clay studio", "catalog"), productIds: [kit.id, draft.id], collections: [{ id: "mugs", slug: "mugs", name: "Mugs", description: "", productIds: [kit.id] }] as never });
  domain("claystudio.com", front.id, null);
});

describe.each([["its own domain", () => OWN], ["PodStore's address", () => `${APP}/sites/${front.id}`]])("a wrong address on %s", (_name, root) => {
  it.each(["/s/not-a-real-product", "/p/soon", "/products/anything", "/collections/not-real", "/pages/nope", "/gift-card", "/s/kit"])("%s shows the store's own page with a 404", async (path) => {
    expect(await go(root() + path)).toMatchObject({ ...missing, front: front.id });
  });
  it.each(["", "/shop", "/p/kit", "/collections/mugs", "/privacy", "/order"])("%s still opens", async (path) => {
    const got = await go(root() + path);
    expect(got).toMatchObject({ status: 200, store: null });
    expect(got.to).toContain(`/shops/${STORE_ID}`);
  });
  it("answers a missing file or data request plainly", async () => {
    expect(await go(`${root()}/wp-login.php`)).toMatchObject({ status: 404, to: null });
  });
});

it("still opens the homepage for a mistyped short link on the store's own domain", async () => {
  expect((await go(`${OWN}/sumer`)).to).toBe(`${OWN}/go/sumer`);
});
it("covers a workspace's plain addresses on PodStore, and keeps the owner's draft previews working", async () => {
  expect(await go(`${APP}/shops/${STORE_ID}/collections/not-real`)).toMatchObject(missing);
  expect(await go(`${APP}/shops/${STORE_ID}/s/nobody`)).toMatchObject(missing);
  expect(await go(`${APP}/p/nobody`)).toMatchObject(missing);
  expect((await go(`${APP}/sites/${front.id}/p/soon?preview=1`)).status).toBe(200);
  expect((await go(`${APP}/shops/${STORE_ID}/thank-you?ref=a`)).status).toBe(200);
});
it("shows a single-product store's own page on its domain and under its address", async () => {
  const { product } = seedPhysicalStore(); domain("glowstore.com", null, product.id);
  const page = { ...missing, store: `${STORE_ID}/glow` };
  expect(await go("https://glowstore.com/products/anything")).toMatchObject(page);
  expect(await go(`${APP}/s/glow/products/x`)).toMatchObject(page);
  expect((await go(`${APP}/s/glow/policies/privacy`)).status).toBe(200);
});
it("never takes a browser's word for whose page to show, or another store's product", async () => {
  expect((await go(`${APP}/zzz/yy`, { [MISSING_HEADER]: other })).store).toBeNull();
  seedProduct({ slug: "theirs", store_id: other });
  expect(await go(`${OWN}/p/theirs`)).toMatchObject(missing);
  expect(readMissing("../../etc")).toBeNull();
});
