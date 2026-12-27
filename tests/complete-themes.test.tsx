import { existsSync, statSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { OWNER_ID, resetFakes, seedStorefront, state, upload } from "./fakes";
import { GET as siteMedia } from "../app/api/site-media/route";
import { STORE_ID } from "../lib/store-config";
import { COMPLETE_THEMES } from "../lib/complete-themes";
import { applyTemplate, findTemplate } from "../lib/site-templates";
import { parseStoreSite, starterSite, type SiteProduct } from "../lib/store-site";
import { installTheme } from "../lib/theme-install";
import { siteProducts } from "../lib/site-products";
import { SiteHome } from "../components/catalog/site-view";
import { SiteContentPage } from "../components/catalog/content-page";
import { publicSiteMediaUrls } from "../lib/site-media";

vi.mock("next/navigation", () => ({ usePathname: () => "/", notFound: () => { throw Error("Not found"); }, useRouter: () => ({ push() {}, refresh() {} }) }));

const homepagePhotos = (theme: (typeof COMPLETE_THEMES)[number]) =>
  theme.homepage.flatMap((block) => [...(block.photo ? [block.photo] : []), ...(block.items ?? []).flatMap((item) => (item.photo ? [item.photo] : []))]);

beforeEach(() => {
  resetFakes();
  upload.mockReset().mockResolvedValue({ data: {}, error: null });
});

describe("complete theme content", () => {
  it("ships every photo it uses, with several photos per product and no fake reviews", () => {
    for (const theme of COMPLETE_THEMES) {
      const files = new Set([
        theme.cover, theme.heroImage, ...homepagePhotos(theme),
        ...theme.collections.map((c) => c.photo), ...theme.products.flatMap((p) => [...p.photos, ...(p.variants ?? []).flatMap((v) => (v.photo ? [v.photo] : []))]),
      ]);
      for (const file of files) {
        const path = `public/themes/${theme.id}/${file}`;
        expect(existsSync(path), path).toBe(true);
        expect(statSync(path).size, path).toBeLessThan(600_000);
      }
      expect(theme.products.length).toBeGreaterThanOrEqual(6);
      for (const product of theme.products) {
        expect(product.photos.length, product.name).toBeGreaterThanOrEqual(2);
        expect(product.price ?? product.variants?.length, product.name).toBeTruthy();
        expect(JSON.stringify(product)).not.toMatch(/review|rated|five-star/i);
      }
      const keys = new Set(theme.products.map((p) => p.key));
      for (const key of [...theme.featured, ...theme.collections.flatMap((c) => c.products)]) expect(keys.has(key), key).toBe(true);
      // Its design is a readable, valid storefront look.
      const template = findTemplate(theme.template)!;
      expect(template).toBeDefined();
      expect(() => parseStoreSite(applyTemplate(starterSite(theme.storeName, "catalog"), template))).not.toThrow();
    }
  });
});

describe("installing a complete theme", () => {
  it("creates a draft storefront with its photos, collections, pages and sample products", async () => {
    const theme = COMPLETE_THEMES.find((t) => t.id === "hearth")!;
    const result = await installTheme(STORE_ID, OWNER_ID, "hearth");
    expect(result.products).toBe(theme.products.length);

    const row = state.storefronts.find((s) => s.id === result.storefrontId)!;
    const site = parseStoreSite(row.site_draft);
    expect(site).toMatchObject({ name: "Hearth & Oak", template: "hearth", mode: "catalog" });
    expect(site.heroImagePath).toMatch(new RegExp(`^${STORE_ID}/site/[0-9a-f-]{36}\\.jpg$`));
    expect(site.collections).toHaveLength(theme.collections.length);
    expect(site.collections.every((c) => c.imagePath?.startsWith(`${STORE_ID}/site/`) && c.productIds.length > 0)).toBe(true);
    expect(site.sections.map((s) => s.type)).toEqual(theme.homepage.map((b) => b.type));
    expect(site.sections.find((s) => s.type === "story")).toMatchObject({ title: "Built slowly, made to stay", imagePath: expect.stringMatching(/\/site\//) });
    // The new blocks arrive filled in: a spotlight on a real product, a gallery whose tiles link to
    // this storefront's own collections and products, questions, and styled backgrounds.
    const hale = state.products.find((p) => p.name === "Hale Leather Sofa")!;
    expect(site.sections.find((s) => s.type === "spotlight")).toMatchObject({ productId: hale.id, tone: "soft" });
    const gallery = site.sections.find((s) => s.type === "gallery")!;
    expect(gallery.items).toHaveLength(6);
    expect(gallery.items!.every((item) => item.imagePath?.startsWith(`${STORE_ID}/site/`))).toBe(true);
    expect(gallery.items!.map((item) => item.target!.split(":")[0])).toEqual(["collection", "collection", "collection", "product", "collection", "collection"]);
    expect(site.sections.find((s) => s.type === "feature")).toMatchObject({ layout: "right", button: { label: "Shop sofas", target: `collection:${site.collections[0].id}` } });
    expect(site.sections.find((s) => s.type === "faq")?.items).toHaveLength(3);
    expect(site.sections.find((s) => s.type === "values")).toMatchObject({ tone: "dark", align: "center", title: "Why Hearth & Oak" });
    expect(site.sections.find((s) => s.type === "banner")?.imagePath).toMatch(/\/site\//);
    expect(site.sections.some((s) => s.type === "quote")).toBe(false);
    expect(site.pages.map((p) => p.title)).toEqual(["About us", "Delivery and returns", "Care guide"]);
    expect(site.navigation[0]).toEqual({ label: "Shop all", target: "shop" });
    expect(site.featuredIds).toHaveLength(6);
    expect(row.site_published ?? null).toBeNull();

    // Products: drafts in this storefront, each with its gallery, options and hidden, empty reviews.
    const products = state.products.filter((p) => site.productIds.includes(p.id));
    expect(products).toHaveLength(6);
    for (const product of products) {
      expect(product).toMatchObject({ status: "draft", kind: "physical", storefront_id: result.storefrontId });
      const page = product.page as { sections: { type: string; enabled: boolean; data: { media?: { path: string }[]; items?: unknown[] } }[] };
      const hero = page.sections.find((s) => s.type === "hero")!;
      expect(hero.data.media!.length).toBeGreaterThanOrEqual(2);
      expect(hero.data.media!.every((m) => m.path.startsWith(`${STORE_ID}/${product.id}/media/`))).toBe(true);
      expect(page.sections.find((s) => s.type === "reviews")).toMatchObject({ enabled: false, data: { items: [] } });
    }
    const juniper = products.find((p) => p.name === "Juniper Velvet Sofa")!;
    const options = state.product_variants.filter((v) => v.product_id === juniper.id);
    expect(options.map((v) => v.options)).toEqual([{ Colour: "Emerald" }, { Colour: "Rust" }]);
    expect(options.every((v) => v.image_path?.startsWith(`${STORE_ID}/${juniper.id}/media/`))).toBe(true);

    // Each photo is uploaded once per use: one per product gallery photo, one per distinct site photo.
    const productPhotos = theme.products.reduce((n, p) => n + p.photos.length, 0);
    const sitePhotos = new Set([theme.heroImage, ...homepagePhotos(theme), ...theme.collections.map((c) => c.photo)]).size;
    expect(upload).toHaveBeenCalledTimes(productPhotos + sitePhotos);

    // The storefront's shop cards carry the gallery for the hover photo.
    const cards = await siteProducts(STORE_ID, false, "/shops/x", site);
    expect(cards.filter((p: SiteProduct) => (p.images?.length ?? 0) >= 2)).toHaveLength(6);
  });

  it("installs twice side by side without address clashes", async () => {
    await installTheme(STORE_ID, OWNER_ID, "maison");
    await installTheme(STORE_ID, OWNER_ID, "maison");
    const slugs = state.products.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs).toContain("essential-cotton-tee-2");
  });

  it("refuses unknown themes and cleans up after a failed photo copy", async () => {
    await expect(installTheme(STORE_ID, OWNER_ID, "nope")).rejects.toMatchObject({ status: 400 });
    const before = state.products.length;
    upload.mockReset().mockResolvedValueOnce({ data: {}, error: null }).mockResolvedValue({ data: null, error: { message: "full" } });
    await expect(installTheme(STORE_ID, OWNER_ID, "glow")).rejects.toMatchObject({ status: 503 });
    expect(state.products).toHaveLength(before);
    expect(state.storefronts.filter((s) => !s.deleted_at)).toHaveLength(0);
  });
});

describe("photos on homepage blocks and collections", () => {
  it("shows a story photo, a banner photo and a collection tile photo", () => {
    const base = starterSite("Hearth", "catalog");
    const photo = `${STORE_ID}/site/11111111-1111-4111-8111-111111111111.jpg`;
    const site = parseStoreSite({
      ...base,
      productIds: ["p1"],
      collections: [{ id: "c1", slug: "living", name: "Living", description: "", productIds: ["p1"], imagePath: photo }],
      sections: [
        { id: "collections-1", type: "collections", enabled: true, title: "Shop by room", text: "" },
        { id: "story-1", type: "story", enabled: true, title: "Our story", text: "We make chairs.", imagePath: photo },
        { id: "banner-1", type: "banner", enabled: true, title: "Sale", text: "", imagePath: photo },
      ],
    });
    const product: SiteProduct = { id: "p1", slug: "chair", href: "/x", name: "Chair", tagline: "", kind: "physical", image: "/a.jpg", images: ["/a.jpg", "/b.jpg"], price: 1000, currency: "usd", draft: false, variants: [] };
    const html = renderToStaticMarkup(<SiteHome site={site} products={[product]} base="/shops/x" />);
    expect(html).toContain("catalog-story catalog-section has-photo");
    expect(html).toContain("catalog-banner has-photo");
    expect(html.match(/11111111-1111-4111-8111-111111111111/g)?.length).toBeGreaterThanOrEqual(3);
    expect(() => parseStoreSite({ ...site, sections: [{ ...site.sections[1], imagePath: "elsewhere/x.jpg" }] })).toThrow("uploaded to this store");
  });
});

describe("serving storefront photos to shoppers", () => {
  const photo = (n: number) => `${STORE_ID}/site/${String(n).repeat(8)}-1111-4111-8111-111111111111.jpg`;
  const get = (path: string) => siteMedia(new Request(`https://pod.example/api/site-media?path=${encodeURIComponent(path)}`));

  it("renders published photos through the allowlisted storage optimizer URL", () => {
    const site = parseStoreSite({ ...starterSite("Showroom", "catalog"), heroImagePath: photo(1) });
    const mediaUrls = publicSiteMediaUrls(site);
    const html = renderToStaticMarkup(<SiteHome site={site} products={[]} base="/sites/showroom" mediaUrls={mediaUrls} />);
    expect(mediaUrls[`/api/site-media?path=${encodeURIComponent(photo(1))}`]).toContain("/storage/v1/object/public/storefront/" + photo(1));
    expect(html).toContain("%2Fstorage%2Fv1%2Fobject%2Fpublic%2Fstorefront%2F");
    expect(html).not.toContain("url=%2Fapi%2Fsite-media");
  });

  it("serves every photo a published storefront shows, on any storefront, and keeps drafts private", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    seedStorefront({ ...starterSite("First", "catalog"), heroImagePath: photo(1) });
    const second = parseStoreSite({
      ...starterSite("Second", "catalog"),
      heroImagePath: photo(2),
      collections: [{ id: "c1", slug: "living", name: "Living", description: "", productIds: [], imagePath: photo(3) }],
      sections: [
        { id: "story-1", type: "story", enabled: true, title: "Story", text: "Hi", imagePath: photo(4) },
        { id: "banner-1", type: "banner", enabled: false, title: "Hidden", text: "", imagePath: photo(5) },
      ],
    });
    seedStorefront(second);
    seedStorefront({ ...starterSite("Draft", "catalog"), heroImagePath: photo(6) }, STORE_ID, false);
    const fetchMedia = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response("image bytes", { headers: { "Content-Type": "image/jpeg" } }));
    try {
      for (const n of [1, 2, 3, 4]) {
        const response = await get(photo(n));
        expect(response.status, `photo ${n}`).toBe(200);
        expect(response.headers.get("location")).toBeNull();
        expect(response.headers.get("content-type")).toBe("image/jpeg");
        expect(await response.text()).toBe("image bytes");
      }
    } finally { fetchMedia.mockRestore(); }
    // A hidden block's photo and a draft storefront's photo aren't public.
    for (const n of [5, 6]) expect((await get(photo(n))).status, `photo ${n}`).toBe(404);
  });
});

describe("rich homepage blocks", () => {
  const photo = `${STORE_ID}/site/22222222-2222-4222-8222-222222222222.jpg`;
  const product: SiteProduct = { id: "p1", slug: "chair", href: "/shops/x/s/chair", name: "Oslo Chair", tagline: "Comfy", description: "A curved chair.", kind: "physical", image: "/a.jpg", images: ["/a.jpg", "/b.jpg"], price: 12900, currency: "usd", draft: false, variants: [{ id: "v1", label: "Standard", price: 12900, image: null }] };
  const site = (sections: unknown[]) => parseStoreSite({
    ...starterSite("Hearth", "catalog"),
    productIds: ["p1"],
    collections: [{ id: "c1", slug: "living", name: "Living", description: "", productIds: ["p1"] }],
    sections,
  });

  it("keeps each block's style, button, product and items, and rejects bad values", () => {
    const parsed = site([
      { id: "f", type: "feature", enabled: true, title: "Made to last", text: "Solid oak.", imagePath: photo, layout: "right", tone: "dark", spacing: "roomy", align: "center", button: { label: "Shop living", target: "collection:c1" } },
      { id: "g", type: "gallery", enabled: true, title: "", text: "", layout: "mosaic", items: [{ title: "Living", text: "", imagePath: photo, target: "product:p1" }] },
      { id: "s", type: "spotlight", enabled: true, title: "Best seller", text: "", productId: "p1", tone: "plain", spacing: "normal", align: "left" },
    ]);
    expect(parsed.sections[0]).toMatchObject({ layout: "right", tone: "dark", spacing: "roomy", align: "center", button: { label: "Shop living", target: "collection:c1" } });
    expect(parsed.sections[1].items).toEqual([{ title: "Living", text: "", imagePath: photo, target: "product:p1" }]);
    // Defaults are dropped, so saved storefronts stay small.
    expect(parsed.sections[2]).toEqual({ id: "s", type: "spotlight", enabled: true, title: "Best seller", text: "", productId: "p1" });
    expect(() => site([{ id: "x", type: "feature", enabled: true, title: "", text: "", button: { label: "Go", target: "collection:missing" } }])).toThrow("missing page, collection or product");
    expect(() => site([{ id: "x", type: "spotlight", enabled: true, title: "", text: "", productId: "elsewhere" }])).toThrow("isn't in this storefront");
    expect(() => site([{ id: "x", type: "stats", enabled: true, title: "", text: "", tone: "neon" }])).toThrow("block background");
    expect(() => site([{ id: "x", type: "gallery", enabled: true, title: "", text: "", items: Array.from({ length: 13 }, () => ({ title: "", text: "" })) }])).toThrow();
  });

  it("renders the new blocks with their own style, and hides empty ones from shoppers", () => {
    const blocks = site([
      { id: "f", type: "feature", enabled: true, title: "Made to last", text: "Solid oak.", imagePath: photo, layout: "right", tone: "dark", button: { label: "Shop living", target: "collection:c1" } },
      { id: "g", type: "gallery", enabled: true, title: "Lookbook", text: "", layout: "mosaic", items: [{ title: "Living", text: "", imagePath: photo, target: "product:p1" }] },
      { id: "s", type: "spotlight", enabled: true, title: "Best seller", text: "", productId: "p1" },
      { id: "t", type: "testimonials", enabled: true, title: "What customers say", text: "", items: [] },
      { id: "q", type: "faq", enabled: true, title: "Questions", text: "", items: [{ title: "Do you deliver?", text: "Yes, everywhere." }] },
      { id: "n", type: "stats", enabled: true, title: "", text: "", items: [{ title: "12 years", text: "making chairs" }], align: "center" },
    ]);
    const html = renderToStaticMarkup(<SiteHome site={blocks} products={[product]} base="/shops/x" />);
    expect(html).toContain('class="catalog-block tone-dark"');
    expect(html).toContain("catalog-feature catalog-section photo-right");
    expect(html).toContain('href="/shops/x/collections/living"');
    expect(html).toContain("catalog-gallery is-mosaic");
    expect(html).toContain('href="/shops/x/s/chair"');
    expect(html).toContain("Oslo Chair");
    expect(html).toContain("$129");
    expect(html).toContain("Do you deliver?");
    expect(html).toContain("12 years");
    expect(html).toContain("catalog-block align-center");
    // No quotes yet: nothing on the live store, a prompt in the studio preview.
    expect(html).not.toContain("What customers say");
    expect(renderToStaticMarkup(<SiteHome site={blocks} products={[product]} base="/shops/x" preview />)).toContain("This block stays hidden until you add a quote");
  });

  it("gives the story block an editorial style only when it's chosen", () => {
    const story = { id: "st", type: "story", enabled: true, title: "Easier to wear", text: "It began simply.", imagePath: photo, button: { label: "Read our full story \u2192", target: "shop" } };
    const render = (section: object) => renderToStaticMarkup(<SiteHome site={site([section])} products={[product]} base="/shops/x" />);

    const classic = render(story);
    expect(site([story]).sections[0]).not.toHaveProperty("layout");
    expect(classic).toContain('class="catalog-story catalog-section has-photo"');
    expect(classic).toContain('class="catalog-button"');
    expect(classic).not.toContain("is-editorial");

    const editorial = render({ ...story, layout: "editorial", tone: "soft", align: "center" });
    expect(editorial).toContain('class="catalog-story catalog-section is-editorial"');
    expect(editorial).toContain('class="catalog-block tone-soft align-center"');
    // Words come before the photo, so phones show them first; the line wraps only the label and heading.
    expect(editorial.indexOf("It began simply.")).toBeLessThan(editorial.indexOf("catalog-story-photo"));
    expect(editorial).toMatch(/catalog-story-intro"><span class="catalog-eyebrow">Our story<\/span><h2>Easier to wear<\/h2><\/div>/);
    expect(editorial).toMatch(/class="catalog-story-link" href="\/shops\/x\/shop">Read our full story<svg/);
    expect(editorial).not.toContain('class="catalog-button"');

    const wordsOnly = render({ ...story, layout: "editorial", imagePath: null });
    expect(wordsOnly).toContain("is-editorial no-photo");
    expect(wordsOnly).toContain("catalog-story-link");
    expect(() => site([{ ...story, type: "banner", layout: "editorial" }])).toThrow("Only the story block");
  });
});

describe("a custom page built with blocks", () => {
  const products = ["a", "b", "c", "d"].map((id) => ({ id: `00000000-0000-4000-8000-00000000000${id}`, slug: id, href: `/${id}`, name: `Product ${id}`, tagline: "", kind: "physical", image: null, price: 1234, currency: "usd", draft: false, variants: [] }) as SiteProduct);
  const site = parseStoreSite({
    ...starterSite("Hearth", "catalog", ""), productIds: products.map((p) => p.id),
    pages: [{ id: "about", slug: "about", title: "About us", body: "Plain words.", sections: [
      { id: "top", type: "hero", enabled: true, label: "Our story", title: "Room to be yourself.", italicWords: ["yourself."], text: "", link: { label: "Why", target: "section:why" } },
      { id: "why", type: "story", enabled: true, title: "Why we exist", text: "Because." },
      { id: "off", type: "story", enabled: false, title: "Hidden words", text: "Not shown." },
      { id: "row", type: "products", enabled: true, title: "Keep close", text: "", layout: "simple", productIds: [products[2].id, products[0].id], button: { label: "Shop all reminders", target: "shop" } },
    ] }],
  });
  const render = (page = site.pages[0]) => renderToStaticMarkup(<SiteContentPage site={site} page={page} products={products} base="" />);

  it("shows its blocks with one main heading, the chosen products and no prices", () => {
    const html = render();
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain('<h1>Room to be <em class="catalog-italic">yourself.</em></h1>');
    expect(html).toContain('href="#s-why"');
    expect(html).toContain('id="s-why"');
    expect(html).not.toContain("Hidden words");
    expect(html.indexOf("Product c")).toBeLessThan(html.indexOf("Product a"));
    expect(html).not.toContain("Product b");
    expect(html).not.toContain("12.34");
    expect(html).toContain("Shop all reminders");
    expect(html).not.toContain("Plain words.");
  });

  it("still shows plain text pages as text", () => {
    const html = render({ ...site.pages[0], plain: true });
    expect(html).toContain("Plain words.");
    expect(html).not.toContain("catalog-side-hero");
  });
});
