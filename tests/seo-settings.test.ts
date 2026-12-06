import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedProduct, seedStorefront, state } from "./fakes";
import { withApps } from "../lib/apps";

const request = vi.hoisted(() => ({ host: null as string | null, storefront: null as string | null }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ ...(request.host ? { host: request.host } : {}), ...(request.storefront ? { "x-veilcode-storefront-id": request.storefront } : {}) }),
}));
import sitemap from "../app/sitemap";
import { NextRequest } from "next/server";
import { proxy } from "../proxy";
import { GET as storefrontSitemapRoute } from "../app/shops/[storeId]/sitemap.xml/route";
import { GET as standaloneSitemapRoute } from "../app/s/[slug]/sitemap.xml/route";
import { effectiveSeo, homeTitle, parseGoogleVerification, parseSeo, SeoSettingsError, seoChecks, storefrontSeoPages } from "../lib/seo-settings";
import { parseStoreSite, SiteError, starterSite } from "../lib/store-site";
import { parseStorePage, starterStorePage, StorePageError } from "../lib/store-page";
import { storefrontMetadata } from "../lib/storefront-seo";
import { generateMetadata as digitalMetadata } from "../app/p/[slug]/page";

const STORE = "c9fdc8a4-3d95-4d43-97f2-b650386179d2";
const PRODUCT = "0b5e3c3e-6f4a-4f63-9a3c-1f0d3a1e2b77";
const SITE_PHOTO = `${STORE}/site/0b5e3c3e-6f4a-4f63-9a3c-1f0d3a1e2b78.webp`;
const any = (path: unknown) => String(path);

beforeEach(() => { resetFakes(); request.host = null; request.storefront = null; });

describe("search settings", () => {
  it("keeps only what was set, as plain single-line text", () => {
    expect(parseSeo(undefined, any)).toBeUndefined();
    expect(parseSeo({ title: "  ", description: "" }, any)).toBeUndefined();
    expect(parseSeo({ title: " Linen  shirts\n| Hearth ", hidden: true, extra: "x" }, any)).toEqual({ title: "Linen shirts | Hearth", hidden: true });
    expect(parseSeo({ hidden: "yes" }, any)).toBeUndefined();
  });

  it("refuses long text, control characters, and photos from elsewhere", () => {
    expect(() => parseSeo({ title: "x".repeat(91) }, any)).toThrow(SeoSettingsError);
    expect(() => parseSeo({ description: "a\u0007b" }, any)).toThrow(SeoSettingsError);
    expect(() => parseSeo([], any)).toThrow(SeoSettingsError);
    expect(() => parseSeo({ image: "https://evil.example/a.png" }, () => { throw new SeoSettingsError("no"); })).toThrow(SeoSettingsError);
  });

  it("fills empty fields with the automatic text", () => {
    expect(effectiveSeo({ description: "Mine" }, { title: "Auto", description: "Auto text" })).toEqual({
      title: "Auto", description: "Mine", custom: { title: false, description: true }, hidden: false,
    });
  });

  it("is saved with storefronts, collections, content pages and product pages", () => {
    const site = starterSite("Hearth", "catalog");
    site.seo = { title: "Hearth | Linen for slow mornings", image: SITE_PHOTO };
    site.collections = [{ id: "c1", slug: "linen", name: "Linen", description: "", productIds: [], imagePath: null, seo: { hidden: true } }];
    site.pages = [{ id: "p1", slug: "about", title: "About", body: "Hi", seo: { description: "Who we are." } }];
    const parsed = parseStoreSite(site);
    expect(parsed.seo).toEqual(site.seo);
    expect(parsed.collections[0].seo).toEqual({ hidden: true });
    expect(parsed.pages[0].seo).toEqual({ description: "Who we are." });
    expect(() => parseStoreSite({ ...site, seo: { image: "https://evil.example/a.png" } })).toThrow(SiteError);

    const page = parseStorePage({ ...starterStorePage(), seo: { title: "Mira Lamp", image: `${STORE}/${PRODUCT}/media/a.webp` } }, STORE, PRODUCT);
    expect(page.seo).toEqual({ title: "Mira Lamp", image: `${STORE}/${PRODUCT}/media/a.webp` });
    expect(() => parseStorePage({ ...starterStorePage(), seo: { image: `${STORE}/another/media/a.webp` } }, STORE, PRODUCT)).toThrow(StorePageError);
    expect(parseStorePage(starterStorePage(), STORE, PRODUCT)).not.toHaveProperty("seo");
  });

  it("lists each storefront page with the text it uses by default", () => {
    const site = starterSite("Hearth", "catalog");
    site.description = "Linen for slow mornings. Made in Lisbon.";
    site.collections = [{ id: "c1", slug: "linen", name: "Linen", description: "", productIds: [], imagePath: null }];
    site.pages = [{ id: "p1", slug: "about", title: "About", body: "## Our story\nWe *love* linen." }];
    const pages = storefrontSeoPages(site);
    expect(pages.map((p) => [p.where, p.path, p.auto.title])).toEqual([
      ["home", "", "Hearth | Linen for slow mornings"],
      ["collection:c1", "/collections/linen", "Linen | Hearth"],
      ["page:p1", "/pages/about", "About | Hearth"],
    ]);
    expect(pages[2].auto.description).toBe("Our story We love linen.");
    expect(homeTitle("Hearth", "")).toBe("Hearth");
  });

  it("points out duplicate titles, missing descriptions, hidden pages and undescribed photos", () => {
    const issues = seoChecks([
      { label: "Home page", where: "home", title: "Hearth", description: "" },
      { label: "Shop", where: "shop", title: "hearth", description: "All products." },
      { label: "Secret", where: "secret", title: "Hearth", description: "", hidden: true },
      { label: "Lamp", where: "lamp", title: "Mira Lamp | A soft light for every room", description: "x".repeat(200), photosWithoutAlt: 2 },
    ]);
    const about = (where: string) => issues.filter((i) => i.where === where).map((i) => i.message);
    expect(about("home").join(" ")).toContain("same search title as Shop");
    expect(about("home").join(" ")).toContain("no description");
    expect(about("secret")).toEqual([expect.stringContaining("hidden from search")]);
    expect(about("lamp").join(" ")).toMatch(/2 photos/);
    expect(about("lamp").join(" ")).toMatch(/200 characters/);
    // Things to fix come before tips.
    expect(issues.findIndex((i) => i.level === "tip")).toBeGreaterThan(issues.findLastIndex((i) => i.level === "fix"));
    expect(seoChecks([{ label: "Home", where: "home", title: "Hearth | Linen for slow mornings", description: "Linen shirts and bedding." }])).toEqual([]);
  });
});

describe("search settings on the live store", () => {
  it("leaves hidden pages and products out of the sitemap", async () => {
    const sofa = seedProduct({ slug: "sofa", kind: "physical", price_amount: null });
    const chair = seedProduct({ slug: "chair", kind: "physical", price_amount: null, page: { ...starterStorePage(), seo: { hidden: true } } });
    const site = { ...starterSite("Hearth", "catalog"), productIds: [sofa.id, chair.id] };
    site.collections = [
      { id: "c1", slug: "living-room", name: "Living room", description: "", productIds: [sofa.id], imagePath: null },
      { id: "c2", slug: "staff", name: "Staff picks", description: "", productIds: [sofa.id], imagePath: null, seo: { hidden: true } },
    ];
    site.pages = [{ id: "p1", slug: "about-us", title: "About us", body: "Hello" }, { id: "p2", slug: "wholesale", title: "Wholesale", body: "Hi", seo: { hidden: true } }];
    const row = seedStorefront(site);
    // Without the Search & SEO app, the owner's settings don't apply: every page is listed.
    const before = (await sitemap()).map((entry) => entry.url).filter((url) => url.includes(row.id));
    expect(before.some((url) => /staff/.test(url)) && before.some((url) => /wholesale/.test(url)) && before.some((url) => /\/s\/chair/.test(url))).toBe(true);
    state.workspace_apps.push({ store_id: row.store_id, app_key: "seo" });
    const urls = (await sitemap()).map((entry) => entry.url).filter((url) => url.includes(row.id));
    expect(urls.some((url) => url.endsWith("/collections/living-room"))).toBe(true);
    expect(urls.some((url) => url.endsWith("/pages/about-us"))).toBe(true);
    expect(urls.some((url) => url.endsWith("/s/sofa"))).toBe(true);
    expect(urls.some((url) => /staff|wholesale|\/s\/chair/.test(url))).toBe(false);
  });

  it("uses the owner's words, and asks search engines to skip hidden pages", async () => {
    const site = { ...starterSite("Hearth", "catalog"), description: "Linen goods." };
    seedStorefront(site);
    const auto = await storefrontMetadata(STORE, site, { path: "/pages/about", title: "About" });
    expect(auto.title).toBe("About");
    expect(auto.description).toBe("Linen goods.");
    expect(auto.robots).toBeUndefined();
    const own = await storefrontMetadata(STORE, site, { path: "/pages/about", title: "About", seo: { title: "Our linen story", description: "Mine.", hidden: true } });
    expect(own.title).toEqual({ absolute: "Our linen story" });
    expect(own.description).toBe("Mine.");
    expect(own.robots).toEqual({ index: false, follow: true });
    expect(own.openGraph).toMatchObject({ title: "Our linen story", description: "Mine." });
  });
});

describe("Google Search Console", () => {
  const FILE = "google1a2b3c4d5e6f7a8b.html";
  const TAG = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-xyz";

  it("takes Google's HTML tag, its code, or the HTML file's name", () => {
    expect(parseGoogleVerification(`<meta name="google-site-verification" content="${TAG}" />`)).toBe(TAG);
    expect(parseGoogleVerification(` ${TAG} `)).toBe(TAG);
    expect(parseGoogleVerification(FILE)).toBe(FILE);
    expect(parseGoogleVerification(`https://example.com/${FILE}`)).toBe(FILE);
    expect(parseGoogleVerification("")).toBe("");
    expect(() => parseGoogleVerification("<script>alert(1)</script>")).toThrow(SeoSettingsError);
    expect(() => parseGoogleVerification("short")).toThrow(SeoSettingsError);
    expect(parseStoreSite({ ...starterSite("Hearth", "catalog"), googleVerification: FILE }).googleVerification).toBe(FILE);
    expect(() => parseStoreSite({ ...starterSite("Hearth", "catalog"), googleVerification: "nope" })).toThrow(SiteError);
  });

  it("leaves the owner's settings out of the live storefront until the app is installed", () => {
    const site = { ...starterSite("Hearth", "catalog"), seo: { title: "Mine" }, googleVerification: TAG };
    site.collections = [{ id: "c1", slug: "linen", name: "Linen", description: "", productIds: [], imagePath: null, seo: { hidden: true } }];
    site.pages = [{ id: "p1", slug: "about", title: "About", body: "Hi", seo: { title: "About us" } }];
    const shown = withApps(site, []);
    expect([shown.seo, shown.googleVerification, shown.collections[0].seo, shown.pages[0].seo]).toEqual([undefined, undefined, undefined, undefined]);
    expect(withApps(site, ["seo"])).toMatchObject({ seo: { title: "Mine" }, googleVerification: TAG });
    // The saved draft itself keeps everything for when the app comes back.
    expect(site.seo).toEqual({ title: "Mine" });
  });

  it("puts the tag on the storefront's pages", async () => {
    const site = { ...starterSite("Hearth", "catalog"), googleVerification: TAG };
    seedStorefront(site);
    expect((await storefrontMetadata(STORE, site, { path: "", title: "Hearth" })).verification).toEqual({ google: TAG });
    // The file kind is answered as a file instead.
    expect((await storefrontMetadata(STORE, { ...site, googleVerification: FILE }, { path: "", title: "Hearth" })).verification).toBeUndefined();
  });

  it("answers the HTML file at the storefront's own address, and only the saved one", async () => {
    const row = seedStorefront({ ...starterSite("Hearth", "catalog"), googleVerification: FILE });
    const uninstalled = await proxy(new NextRequest(`https://delivery.example.com/sites/${row.id}/${FILE}`));
    expect(uninstalled.status === 200 && (await uninstalled.text()).startsWith("google-site-verification")).toBe(false);
    state.workspace_apps.push({ store_id: row.store_id, app_key: "seo" });
    const response = await proxy(new NextRequest(`https://delivery.example.com/sites/${row.id}/${FILE}`));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(`google-site-verification: ${FILE}`);
    const other = await proxy(new NextRequest(`https://delivery.example.com/sites/${row.id}/google0000000000000000.html`));
    expect(other.status === 200 && (await other.text()).startsWith("google-site-verification")).toBe(false);
  });

  it("gives each storefront its own sitemap to submit", async () => {
    const sofa = seedProduct({ slug: "sofa", kind: "physical", price_amount: null });
    const row = seedStorefront({ ...starterSite("Hearth", "catalog"), productIds: [sofa.id] });
    request.storefront = row.id;
    const params = Promise.resolve({ storeId: row.store_id });
    const response = await storefrontSitemapRoute(new Request("https://delivery.example.com/x"), { params });
    expect(response.headers.get("content-type")).toContain("application/xml");
    const xml = await response.text();
    expect(xml).toContain(`<loc>https://delivery.example.com/sites/${row.id}</loc>`);
    expect(xml).toContain(`<loc>https://delivery.example.com/sites/${row.id}/s/sofa</loc>`);
    request.storefront = null;
    expect((await storefrontSitemapRoute(new Request("https://delivery.example.com/x"), { params })).status).toBe(404);
  });
});

describe("digital product search settings on the page", () => {
  const meta = (slug: string) => digitalMetadata({ params: Promise.resolve({ slug, storeId: STORE }), searchParams: Promise.resolve({}) });
  it("apply only while the workspace has Search & SEO", async () => {
    const row = seedProduct({ store_id: STORE, slug: "kit", page: { seo: { title: "Studio kit for designers", description: "Own words.", hidden: true } } });
    const without = await meta("kit");
    expect(without.title).toBe(row.name);
    expect(without.description).toBe(row.tagline);
    expect(without.robots).toBeUndefined();
    state.workspace_apps.push({ store_id: STORE, app_key: "seo" });
    const withApp = await meta("kit");
    expect(withApp.title).toEqual({ absolute: "Studio kit for designers" });
    expect(withApp.description).toBe("Own words.");
    expect(withApp.robots).toEqual({ index: false, follow: true });
  });
});

describe("single-product stores and Google Search Console", () => {
  const FILE = "google1a2b3c4d5e6f7a8b.html";
  const TAG = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-";
  const store = (page: Record<string, unknown>, overrides: Parameters<typeof seedProduct>[0] = {}) =>
    seedProduct({ store_id: STORE, slug: "mira-lamp", kind: "physical", page: { ...starterStorePage(), ...page }, ...overrides });
  const googleAnswer = async (url: string) => {
    const response = await proxy(new NextRequest(url));
    return response.status === 200 && (await response.text()) === `google-site-verification: ${FILE}`;
  };

  it("keeps the store's verification code with its page", () => {
    expect(parseStorePage({ ...starterStorePage(), googleVerification: `https://example.com/${FILE}` }, STORE, PRODUCT).googleVerification).toBe(FILE);
    expect(parseStorePage({ ...starterStorePage(), googleVerification: TAG }, STORE, PRODUCT).googleVerification).toBe(TAG);
    expect(parseStorePage({ ...starterStorePage(), googleVerification: "" }, STORE, PRODUCT)).not.toHaveProperty("googleVerification");
    expect(() => parseStorePage({ ...starterStorePage(), googleVerification: "nope" }, STORE, PRODUCT)).toThrow(/page\.seo/);
  });
  it("answers Google's file at the store's address only with Search & SEO", async () => {
    store({ googleVerification: FILE });
    expect(await googleAnswer(`https://delivery.example.com/s/mira-lamp/${FILE}`)).toBe(false);
    state.workspace_apps.push({ store_id: STORE, app_key: "seo" });
    expect(await googleAnswer(`https://delivery.example.com/s/mira-lamp/${FILE}`)).toBe(true);
    expect(await googleAnswer(`https://delivery.example.com/shops/${STORE}/s/mira-lamp/${FILE}`)).toBe(true);
    expect(await googleAnswer(`https://delivery.example.com/s/mira-lamp/google0000000000000000.html`)).toBe(false);
    expect(await googleAnswer(`https://delivery.example.com/s/another/${FILE}`)).toBe(false);
  });
  it("leaves out stores that belong to a storefront or aren't published", async () => {
    state.workspace_apps.push({ store_id: STORE, app_key: "seo" });
    store({ googleVerification: FILE }, { status: "draft" });
    expect(await googleAnswer(`https://delivery.example.com/s/mira-lamp/${FILE}`)).toBe(false);
    store({ googleVerification: FILE }, { slug: "in-a-storefront", storefront_id: "3aacc3d6-21c6-4223-b0ff-f87918085caf" });
    expect(await googleAnswer(`https://delivery.example.com/s/in-a-storefront/${FILE}`)).toBe(false);
  });
  it("gives the store its own sitemap", async () => {
    store({});
    const params = Promise.resolve({ slug: "mira-lamp" });
    const response = await standaloneSitemapRoute(new Request("https://delivery.example.com/x"), { params });
    expect(response.headers.get("content-type")).toContain("application/xml");
    expect(await response.text()).toContain("<loc>https://delivery.example.com/s/mira-lamp</loc>");
    expect((await standaloneSitemapRoute(new Request("https://delivery.example.com/x"), { params: Promise.resolve({ slug: "missing" }) })).status).toBe(404);
  });
  it("leaves the sitemap empty when the store is hidden from search", async () => {
    state.workspace_apps.push({ store_id: STORE, app_key: "seo" });
    store({ seo: { hidden: true } });
    const response = await standaloneSitemapRoute(new Request("https://delivery.example.com/x"), { params: Promise.resolve({ slug: "mira-lamp" }) });
    expect(await response.text()).not.toContain("<loc>");
  });
});
