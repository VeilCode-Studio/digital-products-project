import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { searchCollections, searchProducts, shopQuery } from "../lib/product-search";
import { parseStoreSite, starterSite, type SiteCollection, type SiteProduct } from "../lib/store-site";
import { SiteFrame, SiteShop } from "../components/catalog/site-view";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push() {}, refresh() {} }) }));

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const product = (n: number, name: string, extra: Partial<SiteProduct> = {}) =>
  ({ id: id(n), slug: `p${n}`, href: `/s/p${n}`, name, tagline: "", kind: "physical", image: null, price: 2000, currency: "usd", draft: false, variants: [], ...extra }) as SiteProduct;
const products = [
  product(1, "Everyday shirt", { tagline: "Washed linen" }),
  product(2, "Linen shirt"),
  product(3, "Café mug"),
  product(4, "Tote", { variants: [{ id: "v", label: "Sage / One size", price: 2000, image: null }] as SiteProduct["variants"] }),
];
const collections = [{ id: "home", slug: "home", name: "Home comforts", description: "", productIds: [id(3)] }] as SiteCollection[];
const names = (query: string) => searchProducts(products, query, collections).map((p) => p.name);

describe("storefront search", () => {
  it("finds words in any order, without accents, in options and collections, best match first", () => {
    expect(names("linen")).toEqual(["Linen shirt", "Everyday shirt"]);
    expect(names("shirt LINEN")).toEqual(["Linen shirt", "Everyday shirt"]);
    expect(names("cafe")).toEqual(["Café mug"]);
    expect(names("sage")).toEqual(["Tote"]);
    expect(names("comforts")).toEqual(["Café mug"]);
    expect(names("velvet")).toEqual([]);
    expect(names("  ")).toHaveLength(4);
    expect(searchCollections(collections, "home").map((c) => c.slug)).toEqual(["home"]);
    expect(searchCollections(collections, "")).toEqual([]);
  });

  it("keeps the shop page as the default and saves only a chosen style", () => {
    const start = { ...starterSite("Hearth", "catalog", ""), productIds: products.map((p) => p.id) };
    expect(parseStoreSite(start)).not.toHaveProperty("search");
    expect(parseStoreSite({ ...start, search: "page" })).not.toHaveProperty("search");
    expect(parseStoreSite({ ...start, search: "side" }).search).toBe("side");
    expect(() => parseStoreSite({ ...start, search: "sideways" })).toThrow("search styles");

    const header = (search?: string) =>
      renderToStaticMarkup(<SiteFrame site={parseStoreSite({ ...start, search })} base="/b" products={products}>x</SiteFrame>);
    expect(header()).toMatch(/<a (?=[^>]*href="\/b\/shop")[^>]*aria-label="Search products"/);
    expect(header("popup")).toMatch(/<button [^>]*aria-label="Search products"/);
    expect(header("bar")).toContain("catalog-search-box");
  });

  it("opens the shop page with the search a shopper typed", () => {
    expect(shopQuery("linen")).toBe("linen");
    expect(shopQuery(["a", "b"])).toBe("");
    expect(shopQuery(undefined)).toBe("");
    const site = parseStoreSite({ ...starterSite("Hearth", "catalog", ""), productIds: products.map((p) => p.id) });
    const html = renderToStaticMarkup(<SiteShop site={site} products={products} initialQuery="linen" />);
    expect(html).toContain("Linen shirt");
    expect(html).not.toContain("Café mug");
  });
});
