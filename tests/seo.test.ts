import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedProduct } from "./fakes";

// Which deployment this is; everything else about the environment stays the normal test setup.
const deployment = vi.hoisted(() => ({ label: "production" as string }));
vi.mock("../lib/env", async (original) => ({ ...(await original<typeof import("../lib/env")>()), deploymentLabel: () => deployment.label }));
// The address a request came in on: the platform unless a test sets a custom domain.
const request = vi.hoisted(() => ({ host: null as string | null }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(request.host ? { host: request.host } : {}) }));
import { randomUUID } from "node:crypto";
import sitemap from "../app/sitemap";
import robots from "../app/robots";
import { breadcrumbLd, digitalProductLd, physicalProductLd, snippet, storefrontLd } from "../lib/seo";
import type { Storefront } from "../lib/storefront";
import { state, seedStorefront } from "./fakes";
import { starterSite } from "../lib/store-site";

beforeEach(() => { resetFakes(); deployment.label = "production"; request.host = null; vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true"); });
const SITE = "https://delivery.example.com";

describe("search engines", () => {
  it("lets crawlers into production only, with the sitemap and without the workspace", async () => {
    const rules = await robots();
    expect(rules.sitemap).toBe(`${SITE}/sitemap.xml`);
    expect(JSON.stringify(rules.rules)).toContain("/admin");
    // Product and storefront photos stay fetchable: Google's product listings need them.
    expect(JSON.stringify(rules.rules)).toContain("/api/site-media");
    deployment.label = "preview";
    expect((await robots()).rules).toEqual({ userAgent: "*", disallow: "/" });
  });

  it("gives a custom domain its own robots file and sitemap address", async () => {
    request.host = "hearthandoak.com";
    const rules = await robots();
    expect(rules.sitemap).toBe("https://hearthandoak.com/sitemap.xml");
    expect(JSON.stringify(rules.rules)).not.toContain("/admin");
  });

  it("lists published, priced products and the help pages, and nothing on previews", async () => {
    seedProduct({ slug: "kit" });
    seedProduct({ slug: "draft-kit", status: "draft" });
    seedProduct({ slug: "unpriced", price_amount: null, stripe_price_id: null });
    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls).toContain(`${SITE}/`);
    expect(urls).toContain(`${SITE}/p/kit`);
    expect(urls).toContain(`${SITE}/support`);
    expect(urls.some((url) => url.includes("draft-kit") || url.includes("unpriced"))).toBe(false);
    deployment.label = "preview";
    expect(await sitemap()).toEqual([]);
  });

  it("describes products the way Google's free listings read them", () => {
    const digital = digitalProductLd(seedProduct({ slug: "kit", price_amount: 2900, cover_path: "c.png" }))!;
    expect(digital).toMatchObject({ "@type": "Product", url: `${SITE}/p/kit`, offers: { price: "29.00", priceCurrency: "USD", availability: "https://schema.org/InStock" } });
    expect(digital.image?.[0]).toMatch(new RegExp(`^${SITE}/api/products/`));
    expect(digitalProductLd(seedProduct({ price_amount: null }))).toBeNull();
    expect(digitalProductLd(seedProduct(), null, "https://merchant.example/product", "Independent merchant")).toMatchObject({ brand: { name: "Independent merchant" }, url: "https://merchant.example/product" });

    const store = {
      product: { id: "p1", slug: "lamp", name: "Mira Lamp", tagline: "Soft light", description: "", currency: "usd", draft: false },
      brand: { name: "Mira" }, variants: [{ id: "v1", label: "White", price: 3900 }, { id: "v2", label: "Black", price: 4200 }],
    } as unknown as Storefront;
    const physical = physicalProductLd(store, ["https://cdn.example/a.jpg"])!;
    expect(physical.offers.map((offer) => offer.price)).toEqual(["39.00", "42.00"]);
    expect(physical).toMatchObject({ brand: { name: "Mira" }, image: ["https://cdn.example/a.jpg"] });
    expect(JSON.stringify(physical)).not.toContain("aggregateRating");
  });

  it("lists every published storefront under its canonical address, once", async () => {
    const sofa = seedProduct({ slug: "sofa", kind: "physical", price_amount: null });
    const site = { ...starterSite("Hearth", "catalog"), productIds: [sofa.id] };
    site.collections = [{ id: "c1", slug: "living-room", name: "Living room", description: "", productIds: [sofa.id], imagePath: null }];
    site.pages = [{ id: "p1", slug: "about-us", title: "About us", body: "Hello" }];
    const row = seedStorefront(site);
    const urls = (await sitemap()).map((entry) => entry.url);
    const base = `${SITE}/sites/${row.id}`;
    expect(urls).toEqual(expect.arrayContaining([base, `${base}/shop`, `${base}/collections/living-room`, `${base}/pages/about-us`, `${base}/s/sofa`]));
    // The storefront's product isn't listed a second time at its old standalone address.
    expect(urls).not.toContain(`${SITE}/s/sofa`);

    // With its own domain, the storefront moves to that domain's sitemap.
    state.store_domains.push({ id: randomUUID(), store_id: row.store_id, storefront_id: row.id, product_id: null, hostname: "hearthandoak.com", status: "active", verification: [], checked_at: null, created_at: new Date().toISOString() });
    expect((await sitemap()).map((entry) => entry.url).some((url) => url.startsWith(base))).toBe(false);
    request.host = "hearthandoak.com";
    const own = (await sitemap()).map((entry) => entry.url);
    expect(own).toEqual(expect.arrayContaining(["https://hearthandoak.com", "https://hearthandoak.com/s/sofa", "https://hearthandoak.com/collections/living-room"]));
    expect(own.some((url) => url.startsWith(SITE))).toBe(false);
    request.host = "unknown.example.org";
    expect(await sitemap()).toEqual([]);
  });

  it("adds shipping and returns to physical offers, from the store's own rates and policy", () => {
    const store = {
      product: { id: "p1", slug: "lamp", name: "Mira Lamp", tagline: "", description: "", currency: "usd", draft: false },
      brand: { name: "Mira" }, variants: [{ id: "v1", label: "White", price: 3900 }],
      shipping: [{ name: "Standard", amount: 500, minDays: 3, maxDays: 5 }],
      policies: { processingDays: { min: 1, max: 2 }, returnWindowDays: 30, returnShippingPaidBy: "store" },
    } as unknown as Storefront;
    const offer = physicalProductLd(store, [])!.offers[0] as Record<string, unknown>;
    expect(offer.shippingDetails).toEqual([expect.objectContaining({
      shippingRate: { "@type": "MonetaryAmount", value: "5.00", currency: "USD" },
      shippingDestination: { "@type": "DefinedRegion", addressCountry: "US" },
      deliveryTime: expect.objectContaining({ handlingTime: expect.objectContaining({ minValue: 1, maxValue: 2 }), transitTime: expect.objectContaining({ minValue: 3, maxValue: 5 }) }),
    })]);
    const live = { ...store, delivery: { countries: ["US"], quoted: true, quotedUs: true, liveUs: true } } as Storefront;
    expect(physicalProductLd(live, [])!.offers[0]).not.toHaveProperty("shippingDetails");
    expect(physicalProductLd(live, [])!.offers[0]).toHaveProperty("hasMerchantReturnPolicy");
    expect(offer.hasMerchantReturnPolicy).toMatchObject({ merchantReturnDays: 30, returnFees: "https://schema.org/FreeReturn" });
    const noReturns = { ...store, policies: { ...store.policies!, returnWindowDays: 0 } } as Storefront;
    expect((physicalProductLd(noReturns, [])!.offers[0] as Record<string, unknown>).hasMerchantReturnPolicy).toMatchObject({ returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted" });
  });

  it("writes breadcrumbs, the brand, and clean descriptions", () => {
    expect(breadcrumbLd([{ name: "Hearth", url: "https://a.com" }, { name: "Sofas", url: "https://a.com/collections/sofas" }]).itemListElement[1]).toEqual({ "@type": "ListItem", position: 2, name: "Sofas", item: "https://a.com/collections/sofas" });
    const [org, web] = storefrontLd({ name: "Hearth", description: "Sofas.", social: [{ url: "https://instagram.com/hearth" }, { url: "javascript:alert(1)" }] }, "https://a.com", "https://a.com/logo.png");
    expect(org).toMatchObject({ "@type": "Organization", name: "Hearth", logo: "https://a.com/logo.png", sameAs: ["https://instagram.com/hearth"] });
    expect(web).toMatchObject({ "@type": "WebSite", name: "Hearth", url: "https://a.com" });
    expect(snippet("## About\n\nWe **make** sofas.")).toBe("About We make sofas.");
    const long = snippet("word ".repeat(80));
    expect(long.length).toBeLessThanOrEqual(155);
    expect(long.endsWith("…")).toBe(true);
  });
});
