import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";

const request = vi.hoisted(() => ({ storefrontId: "" }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: vi.fn(), delete: vi.fn() }),
  headers: async () => new Headers({ host: "delivery.example.com", ...(request.storefrontId ? { "x-veilcode-storefront-id": request.storefrontId } : {}) }),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/",
  notFound: () => {
    throw Error("Not found");
  },
  redirect: (to: string) => {
    throw Error(`Redirect ${to}`);
  },
  useRouter: () => ({ push() {}, refresh() {} }),
}));

import { OWNER_ID, resetFakes, seedPhysicalStore, seedProduct, seedStorefront, signUrl } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { pickRelated } from "../lib/related-picks";
import { parseStorePage, StorePageError } from "../lib/store-page";
import { parseStoreSite, starterSite } from "../lib/store-site";
import { getStorefront } from "../lib/storefront";
import { createStorefrontPreview } from "../lib/storefront-previews";
import { SiteFrame, SiteShop } from "../components/catalog/site-view";
import { RelatedProducts } from "../components/storefront/related-products";
import SharedPreview from "../app/preview/storefront/[token]/[[...path]]/page";
import StorePage from "../app/s/[slug]/page";

beforeEach(() => {
  resetFakes();
  request.storefrontId = "";
});

describe("choosing related products", () => {
  const items = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id }));
  const ids = (list: { id: string }[]) => list.map((item) => item.id);

  it("keeps the owner's picks in order, skipping this product and anything unavailable", () => {
    expect(ids(pickRelated("a", items, { source: "picked", productIds: ["d", "a", "missing", "b"], count: 2 }))).toEqual(["d", "b"]);
  });

  it("fills automatic suggestions from the same collection first, then the catalog, up to the count", () => {
    const collections = [{ productIds: ["x", "e", "c"] }, { productIds: ["c", "f", "e"] }, { productIds: ["b"] }];
    expect(ids(pickRelated("c", items, { source: "auto", productIds: [], count: 4 }, collections))).toEqual(["e", "f", "a", "b"]);
    expect(ids(pickRelated("c", items, { source: "auto", productIds: [], count: 2 }))).toEqual(["a", "b"]);
  });
});

describe("the Related products section", () => {
  const STORE = "c9fdc8a4-3d95-4d43-97f2-b650386179d2";
  const PRODUCT = "0b5e3c3e-6f4a-4f63-9a3c-1f0d3a1e2b77";
  const hero = { id: "hero", type: "hero", data: { media: [{ path: `${STORE}/${PRODUCT}/media/a.webp`, kind: "image", alt: "" }] } };
  const page = (data: Record<string, unknown>, extra: unknown[] = []) => ({ version: 1, sections: [hero, { id: "related", type: "related", data }, ...extra] });

  it("defaults to four automatic suggestions in a grid and drops repeated picks", () => {
    const [, related] = parseStorePage(page({ source: "picked", productIds: ["p-1", "p-1", "p-2"], title: " More " }), STORE, PRODUCT).sections;
    expect(related).toMatchObject({ type: "related", data: { title: "More", source: "picked", productIds: ["p-1", "p-2"], count: 4, layout: "grid" } });
    const [, auto] = parseStorePage(page({ source: "anything", layout: "row", count: 6 }), STORE, PRODUCT).sections;
    expect(auto.data).toMatchObject({ source: "auto", layout: "row", count: 6 });
  });

  it("rejects odd product ids, too many picks, a bad count and a second section", () => {
    expect(() => parseStorePage(page({ productIds: ["../secret"] }), STORE, PRODUCT)).toThrow(StorePageError);
    expect(() => parseStorePage(page({ productIds: Array.from({ length: 9 }, (_, i) => `p-${i}`) }), STORE, PRODUCT)).toThrow(/at most 8/);
    expect(() => parseStorePage(page({ count: 12 }), STORE, PRODUCT)).toThrow(/from 2 to 8/);
    expect(() => parseStorePage(page({}, [{ id: "related-2", type: "related", data: {} }]), STORE, PRODUCT)).toThrow(/only appear once/);
  });

  it("links each card to its product when the page has no bag", () => {
    const html = renderToStaticMarkup(
      <RelatedProducts id="related" title="" layout="row" products={[
        { id: "p1", slug: "tote", href: "https://shop.example/s/tote", name: "Canvas tote", tagline: "", kind: "physical", image: null, price: null, currency: "usd", draft: false, variants: [{ id: "v1", label: "Standard", price: 2500, image: null }, { id: "v2", label: "Large", price: 3000, image: null }] },
      ]} />,
    );
    expect(html).toContain("You might also like");
    expect(html).toContain("layout-row");
    expect(html).toContain('href="https://shop.example/s/tote"');
    expect(html).toContain("From $25.00");
    expect(renderToStaticMarkup(<RelatedProducts id="related" title="" layout="grid" products={[]} />)).toBe("");
  });
});

describe("collection buttons", () => {
  it("wrap by default, and can wrap on phones only or keep one swipeable line", () => {
    const base = starterSite("Morrow", "catalog");
    expect(parseStoreSite({ ...base, look: { ...base.look, pills: "wrap-phone" } }).look.pills).toBe("wrap-phone");
    expect(parseStoreSite({ ...base, look: { ...base.look, pills: "scroll" } }).look.pills).toBe("scroll");
    expect(parseStoreSite({ ...base, look: { ...base.look, pills: "wrap" } }).look).not.toHaveProperty("pills");
    expect(() => parseStoreSite({ ...base, look: { ...base.look, pills: "zigzag" } })).toThrow();
    const site = { ...base, collections: [{ id: "tops", slug: "tops", name: "Tops", description: "", productIds: [] }] };
    expect(renderToStaticMarkup(<SiteFrame site={site} base=""><SiteShop site={site} products={[]} preview /></SiteFrame>)).toContain('data-pills="wrap"');
    const scrolling = { ...site, look: { ...site.look, pills: "scroll" as const } };
    expect(renderToStaticMarkup(<SiteFrame site={scrolling} base=""><SiteShop site={scrolling} products={[]} preview /></SiteFrame>)).toContain('data-pills="scroll"');
  });
});

describe("product pages with related products", () => {
  const relatedSection = { id: "related", type: "related", enabled: true, data: { title: "Pairs well", source: "auto", count: 4, layout: "grid" } };
  function catalog(published: boolean) {
    const lamp = seedPhysicalStore({ status: published ? "published" : "draft" }).product;
    lamp.page = { ...(lamp.page as { version: 1; sections: unknown[] }), sections: [...(lamp.page as { sections: unknown[] }).sections, relatedSection] };
    const kit = seedProduct({ slug: "kit", name: "Starter Kit" });
    const notes = seedProduct({ slug: "notes", name: "Field Notes" });
    const unfinished = seedProduct({ slug: "unfinished", name: "Unfinished Draft", status: "draft" });
    const site = {
      ...starterSite("Morrow", "catalog"),
      productIds: [lamp.id, kit.id, notes.id, unfinished.id],
      collections: [{ id: "light", slug: "light", name: "Light", description: "", productIds: [notes.id, lamp.id] }],
    };
    return { lamp, kit, notes, unfinished, storefront: seedStorefront(site, STORE_ID, published) };
  }

  it("shows the real draft product page in a shared preview link, with a demo bag and draft suggestions", async () => {
    const { storefront } = catalog(false);
    const token = (await createStorefrontPreview(STORE_ID, OWNER_ID, storefront.id)).url.split("/").pop()!;
    const html = renderToStaticMarkup(await SharedPreview({ params: Promise.resolve({ token, path: ["s", "glow"] }), searchParams: Promise.resolve({}) }));
    expect(html).toContain("st-gallery");
    expect(html).toContain("Add to bag");
    expect(html).not.toContain("only you can see this page");
    expect(html).toContain("Pairs well");
    // Same collection first, then the rest of the catalog; drafts show only because this is a preview.
    expect(html.indexOf("Field Notes")).toBeLessThan(html.indexOf("Starter Kit"));
    expect(html).toContain("Unfinished Draft");
  });

  it("never serves a draft to another storefront's preview or to the public", async () => {
    catalog(false);
    const other = seedStorefront(starterSite("Elsewhere", "catalog"), STORE_ID, false);
    expect(await getStorefront("glow", { sharedStorefrontId: other.id })).toBeNull();
    expect(await getStorefront("glow")).toBeNull();
  });

  it("suggests only published products on the live page", async () => {
    const { storefront } = catalog(true);
    request.storefrontId = storefront.id;
    const stream = await renderToReadableStream(await StorePage({ params: Promise.resolve({ slug: "glow", storeId: STORE_ID }), searchParams: Promise.resolve({}) }));
    const html = await new Response(stream).text();
    const start = html.indexOf("st-related"), related = html.slice(start, html.indexOf("</section>", start));
    expect(related).toContain("Pairs well");
    expect(related).toContain("Field Notes");
    expect(related).toContain("Starter Kit");
    expect(related).not.toContain("Unfinished Draft");
    // The product itself is never suggested under its own page.
    expect(related).not.toContain("/s/glow");
  });

  it("shows a digital draft's real page in the preview with checkout off", async () => {
    const { storefront, unfinished } = catalog(false);
    const token = (await createStorefrontPreview(STORE_ID, OWNER_ID, storefront.id)).url.split("/").pop()!;
    const html = renderToStaticMarkup(await SharedPreview({ params: Promise.resolve({ token, path: ["p", unfinished.slug] }), searchParams: Promise.resolve({}) }));
    expect(html).toContain("Checkout is off in this preview");
    expect(html).toContain("How delivery works");
    expect(html).not.toContain('aria-label="Product images"');
    expect(html).not.toContain("Back to the editor");
  });

  it("shows optional showcase images in a shared digital preview with private image URLs", async () => {
    const { storefront, unfinished } = catalog(false);
    unfinished.cover_path = null;
    const first = `${STORE_ID}/${unfinished.id}/covers/${randomUUID()}.png`;
    const second = `${STORE_ID}/${unfinished.id}/covers/${randomUUID()}.png`;
    unfinished.showcase_images = [first, second].map(path => ({ path, contentType: "image/png" }));
    signUrl.mockImplementation(async (path: string) => ({ data: { signedUrl: `https://example.supabase.co/${path.split("/").pop()}` }, error: null }));
    const token = (await createStorefrontPreview(STORE_ID, OWNER_ID, storefront.id)).url.split("/").pop()!;
    const html = renderToStaticMarkup(await SharedPreview({ params: Promise.resolve({ token, path: ["p", unfinished.slug] }), searchParams: Promise.resolve({}) }));
    expect(html).toContain('aria-label="Product images"');
    expect(html).toContain("Checkout is off in this preview");
    expect(html).not.toContain(first);
    expect(signUrl).toHaveBeenCalledWith(first, 600);
    expect(signUrl).toHaveBeenCalledWith(second, 600);
  });
});

describe("the newsletter form in a preview", () => {
  it("can be tried, and says sign-ups open when the store goes live", async () => {
    const { NewsletterForm } = await import("../components/catalog/product-extras");
    const html = renderToStaticMarkup(<NewsletterForm shopName="Morrow" preview />);
    expect(html).toContain("Preview: sign-ups open when the store goes live.");
    expect(html).not.toContain("disabled");
  });
});
