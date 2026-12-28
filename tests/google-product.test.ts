import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedPhysicalStore, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { colorProblem, googleListingOf, googleNeeds, googleProblems, googleVariant, parseGoogleListing } from "../lib/google-product";
import { googleCategoryPath, searchGoogleCategories } from "../lib/google-taxonomy";
import { parseStorePage } from "../lib/store-page";
import { applyGoogleListing, applySuggested, googleListings } from "../lib/google-listings";
import { storefrontFeed, standaloneFeed, feedXml } from "../lib/google-feed";

vi.setConfig({ testTimeout: 20_000 });
beforeEach(() => resetFakes());
const DRESSES = 2271, TOPS = 212, MUGS = 2169, HANDBAGS = 3032, KEYCHAINS = 175, CUFFLINKS = 193;
const variants = (...options: Record<string, string>[]) => options.map((o) => ({ options: o }));

describe("Google's category list", () => {
  it("names categories and finds them by everyday words", () => {
    expect(googleCategoryPath(TOPS)).toBe("Apparel & Accessories > Clothing > Shirts & Tops");
    expect(googleCategoryPath(MUGS)).toBe("Home & Garden > Kitchen & Dining > Tableware > Drinkware > Mugs");
    expect(googleCategoryPath(123456)).toBeNull();
    expect(searchGoogleCategories("dress")[0].id).toBe(DRESSES);
    expect(searchGoogleCategories("mugs")[0].id).toBe(MUGS);
    expect(searchGoogleCategories("shirts")[0].id).toBe(TOPS);
    expect(searchGoogleCategories("   ")).toEqual([]);
    expect(searchGoogleCategories("zzzz")).toEqual([]);
  });
});

describe("what a category needs", () => {
  it("asks for everything on clothing, no size on bags, and nothing on a mug", () => {
    expect(googleNeeds(DRESSES)).toEqual({ gender: true, ageGroup: true, color: true, size: true });
    expect(googleNeeds(HANDBAGS)).toEqual({ gender: true, ageGroup: true, color: true, size: false });
    expect(googleNeeds(KEYCHAINS)).toEqual({ gender: false, ageGroup: false, color: true, size: false });
    expect(googleNeeds(CUFFLINKS)).toEqual({ gender: true, ageGroup: false, color: true, size: false });
    expect(googleNeeds(MUGS)).toEqual({ gender: false, ageGroup: false, color: false, size: false });
    expect(googleNeeds(undefined).size).toBe(false);
  });
  it("lists what's missing in plain words, and never fills it in", () => {
    expect(googleProblems({}, variants({})).map((p) => p.field)).toEqual(["category"]);
    expect(googleProblems({ category: MUGS }, variants({ Size: "11 oz" }))).toEqual([]);
    expect(googleProblems({ category: DRESSES }, variants({})).map((p) => p.field)).toEqual(["gender", "ageGroup", "color", "size"]);
    expect(googleProblems({ category: DRESSES, gender: "female", ageGroup: "adult" }, variants({ Color: "Red", Size: "M" }))).toEqual([]);
    expect(googleProblems({ category: DRESSES, gender: "female", ageGroup: "adult" }, variants({ Color: "Red", Size: "M" }, { Color: "Red" }))[0].text).toBe("Add a size on 1 of 2 options. For one size fits all, write “One size”.");
  });
  it("points out sizes in the colour option and sizes with advice in them", () => {
    const shirt = { category: TOPS, gender: "male", ageGroup: "adult" } as const;
    const rows = variants({ Color: "M Recommended 85 105kg", size: "Khaki Collar" });
    expect(googleProblems(shirt, rows)[0].text).toContain("The colour reads like a size: “M Recommended 85 105kg”");
    const mapped = { ...shirt, colorOption: "size", sizeOption: "Color" };
    expect(googleProblems(mapped, rows).map((p) => p.text)).toEqual(["Shorten the size for Google: “M Recommended 85 105kg”. Shoppers keep seeing the full text."]);
    const labelled = { ...mapped, sizes: { "M Recommended 85 105kg": "M" } };
    expect(googleProblems(labelled, rows)).toEqual([]);
    expect(googleVariant(labelled, rows[0].options)).toEqual({ color: "Khaki Collar", size: "M" });
  });
});

describe("the saved fields", () => {
  it("keep only valid values, and nothing at all when empty", () => {
    expect(parseGoogleListing({})).toBeUndefined();
    expect(parseGoogleListing({ gender: "", color: "  " })).toBeUndefined();
    expect(parseGoogleListing({ category: TOPS, gender: "unisex", ageGroup: "kids", color: " Natural ", sizes: { M: "", L: " L " } })).toEqual({ category: TOPS, gender: "unisex", ageGroup: "kids", color: "Natural", sizes: { L: "L" } });
    for (const bad of [{ gender: "women" }, { ageGroup: "teen" }, { category: "212" }, { category: 1.5 }, { color: "Red, Blue" }, { color: "42" }, { size: "N/A" }, { sizes: { M: "none" } }, []]) expect(() => parseGoogleListing(bad)).toThrow();
    expect(googleListingOf({ google: { gender: "women" } })).toEqual({});
  });
  it("say why Google refuses a colour", () => {
    expect(colorProblem("Black/White")).toBeNull();
    expect(colorProblem("Multicolored")).toMatch(/Name the main colour/);
    expect(colorProblem("a/b/c/d")).toMatch(/up to three/);
  });
  it("are part of the product's page document", () => {
    const { product } = seedPhysicalStore();
    const page = { ...(product.page as object), google: { category: TOPS, gender: "female" } };
    expect(parseStorePage(page, STORE_ID, product.id).google).toEqual({ category: TOPS, gender: "female" });
    expect(() => parseStorePage({ ...page, google: { gender: "x" } }, STORE_ID, product.id)).toThrow("page.google");
  });
});

describe("the feed", () => {
  const google = { category: TOPS, gender: "unisex", ageGroup: "adult", sizes: { "M Recommended 85 105kg": "M" } };
  it("sends the details on every option, to Google and to Pinterest", async () => {
    const { product } = seedPhysicalStore();
    (product.page as Record<string, unknown>).google = google;
    state.product_variants.forEach((v, i) => { v.options = { Color: ["Black", "White"][i], Size: "M Recommended 85 105kg" }; });
    for (const app of ["seo", "pinterest", "google_merchant"] as const) {
      state.workspace_apps = [{ store_id: STORE_ID, app_key: app }];
      const xml = feedXml((await standaloneFeed(product.id, app))!);
      for (const tag of ["<g:google_product_category>212</g:google_product_category>", "<g:gender>unisex</g:gender>", "<g:age_group>adult</g:age_group>", "<g:size>M</g:size>"]) expect(xml.split(tag)).toHaveLength(3);
      expect(xml).toContain("<g:color>Black</g:color>");
      // What shoppers see keeps its own words.
      expect(xml).toContain("M Recommended 85 105kg</title>");
    }
  });
  it("uses the one colour only where no option holds a colour, and adds nothing that isn't set", async () => {
    const { product } = seedPhysicalStore();
    state.workspace_apps = [{ store_id: STORE_ID, app_key: "seo" }];
    (product.page as Record<string, unknown>).google = { color: "Natural" };
    expect(feedXml((await standaloneFeed(product.id))!)).not.toContain("Natural");
    state.product_variants.forEach((v) => { v.options = {}; });
    const xml = feedXml((await standaloneFeed(product.id))!);
    expect(xml.split("<g:color>Natural</g:color>")).toHaveLength(3);
    for (const tag of ["g:gender", "g:age_group", "g:google_product_category", "g:size"]) expect(xml).not.toContain(tag);
  });
  it("is only served to an app the workspace installed", async () => {
    seedPhysicalStore();
    expect(await storefrontFeed("3aacc3d6-21c6-4223-b0ff-f87918085caf", "google_merchant")).toBeNull();
  });
});

describe("many products at once", () => {
  it("changes only the fields chosen, on this workspace's products", async () => {
    const { product } = seedPhysicalStore();
    (product.page as Record<string, unknown>).google = { color: "Natural", gender: "male" };
    const revision = product.revision;
    expect(await applyGoogleListing(STORE_ID, { ids: [product.id, "someone-elses"], category: TOPS, ageGroup: "adult" })).toEqual({ updated: 1, failed: 1 });
    const saved = state.products.find((p) => p.id === product.id)!;
    expect(googleListingOf(saved.page)).toEqual({ color: "Natural", gender: "male", category: TOPS, ageGroup: "adult" });
    expect((saved.page as { sections: unknown[] }).sections).toHaveLength(1);
    expect(saved.revision).toBe(revision + 1);
    expect(await applyGoogleListing("11111111-1111-4111-8111-111111111111", { ids: [product.id], gender: "female" })).toEqual({ updated: 0, failed: 1 });
    expect(googleListingOf(state.products.find((p) => p.id === product.id)!.page).gender).toBe("male");
  });
  it("refuses an empty change, an unknown category and an empty list", async () => {
    const { product } = seedPhysicalStore();
    await expect(applyGoogleListing(STORE_ID, { ids: [product.id] })).rejects.toThrow("Choose a category");
    await expect(applyGoogleListing(STORE_ID, { ids: [product.id], category: 123456 })).rejects.toThrow("from the list");
    await expect(applyGoogleListing(STORE_ID, { ids: [], gender: "male" })).rejects.toThrow("at least one product");
  });
  it("saves its own suggestions only for the products ticked, keeping what was set", async () => {
    const { product } = seedPhysicalStore({ name: "Glow Mug" });
    expect((await googleListings(STORE_ID))[0].suggested).toMatchObject({ listing: { category: MUGS } });
    expect(googleListingOf(state.products[0].page)).toEqual({});
    expect(await applySuggested("11111111-1111-4111-8111-111111111111", { ids: [product.id] })).toEqual({ updated: 0, failed: 1 });
    expect(await applySuggested(STORE_ID, { ids: [product.id] })).toEqual({ updated: 1, failed: 0 });
    expect(googleListingOf(state.products.find((p) => p.id === product.id)!.page)).toEqual({ category: MUGS });
    expect((await googleListings(STORE_ID))[0]).toMatchObject({ suggested: null, problems: [] });
  });
  it("shows what each product still needs", async () => {
    const { product } = seedPhysicalStore();
    let [row] = await googleListings(STORE_ID);
    expect(row).toMatchObject({ id: product.id, state: "live", options: 2, category: null });
    expect(row.problems.map((p) => p.field)).toEqual(["category"]);
    await applyGoogleListing(STORE_ID, { ids: [product.id], category: MUGS });
    [row] = await googleListings(STORE_ID);
    expect(row.problems).toEqual([]);
    expect(row.category?.path).toMatch(/Mugs$/);
    state.shipping_rates = [];
    expect((await googleListings(STORE_ID))[0].problems.map((p) => p.field)).toEqual(["shipping"]);
  });
});
