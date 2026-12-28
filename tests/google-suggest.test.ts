import { describe, expect, it } from "vitest";
import { SUGGESTED_CATEGORIES, suggestGoogle, supplierWords } from "../lib/google-suggest";
import { googleCategoryPath } from "../lib/google-taxonomy";
import { issueFix, waitingOnGoogle } from "../lib/google-merchant-shared";

const grid = (a: [string, string[]], b?: [string, string[]]) => a[1].flatMap((x) => (b ? b[1].map((y) => ({ options: { [a[0]]: x, [b[0]]: y } })) : [{ options: { [a[0]]: x } }]));
const cj = (slug: string) => [supplierWords(`https://cjdropshipping.com/product/${slug}-p-1670733105923100672.html`)!];

describe("details read from the product", () => {
  it("names only categories on Google's list", () => {
    for (const { id, path } of SUGGESTED_CATEGORIES) expect(googleCategoryPath(id), path).toBe(path);
  });
  it("fills in a dress from its name, its supplier and its sizes", () => {
    const found = suggestGoogle({ name: "Tie Waist Shirt Dress", supplier: cj("women-lace-up-shirt-dress"), variants: grid(["Color", ["Black", "Red"]], ["Size", ["S", "XL"]]) })!;
    expect(found).toMatchObject({ listing: { category: 2271, gender: "female", ageGroup: "adult" }, complete: true });
    expect(found.lines.map((line) => line.why)).toEqual(["the name says “dress”", "your supplier says “women”", "it comes in adult sizes"]);
  });
  it("sorts out a supplier's swapped options and wordy sizes", () => {
    const found = suggestGoogle({ name: "Contrast Panel Tee", supplier: cj("half-sleeve-women"), variants: grid(["Color", ["M Recommended 85 105kg", "2XL Recommended 130 145kg"]], ["size", ["Khaki Collar", "Orange Collar"]]) })!;
    expect(found).toMatchObject({ complete: true, listing: { category: 212, sizeOption: "Color", colorOption: "size", sizes: { "M Recommended 85 105kg": "M", "2XL Recommended 130 145kg": "2XL" } } });
  });
  it("uses Printful's own name for a blank", () => {
    expect(suggestGoogle({ name: "Quiet Is a Choice Softstyle Tee", supplier: ["Unisex Basic Softstyle T-Shirt | Gildan 64000"], variants: grid(["Color", ["Black"]], ["Size", ["S", "2XL"]]) })).toMatchObject({ complete: true, listing: { category: 212, gender: "unisex", ageGroup: "adult" } });
    for (const [name, id] of [["No Can Be Kind Mug", 2169], ["Carry Only What Is Yours Eco Tote", 5608], ["Permission to Rest Matte Art Print", 500044]] as const) expect(suggestGoogle({ name, variants: grid(["Size", ["11 oz"]]) })).toEqual({ listing: { category: id }, category: expect.anything(), lines: [expect.anything()], complete: true });
  });
  it("leaves out what nothing says", () => {
    const jeans = suggestGoogle({ name: "Everyday Wide Leg Jeans", supplier: cj("wide-leg-pants-for"), variants: grid(["Color", ["S", "3XL"]], ["Size", ["Black", "Navy Blue"]]) })!;
    expect(jeans.listing.gender).toBeUndefined();
    expect(jeans.complete).toBe(false);
    expect(suggestGoogle({ name: "Peach Marble Claw Clip", variants: [{ options: {} }] })!.listing).toEqual({ category: 543645, color: "Peach" });
    for (const name of ["Dell Precision 5860 Tower", "Dress Hanger", "Shoe Rack", "Mug Warmer"]) expect(suggestGoogle({ name, variants: [{ options: {} }] })).toBeNull();
  });
  it("never decides who children's clothes are for", () => {
    expect(suggestGoogle({ name: "Kids Dinosaur Tee", supplier: ["Youth tee, women's fit"], variants: grid(["Color", ["Green"]], ["Size", ["S", "M"]]) })!.listing).toEqual({ category: 212 });
  });
  it("never replaces what the merchant chose", () => {
    const source = { name: "Linen Shirt", supplier: ["Shirt for women"], variants: grid(["Color", ["Blue"]], ["Size", ["M"]]) };
    expect(suggestGoogle(source, { category: 212, gender: "unisex" })!.listing).toEqual({ ageGroup: "adult" });
    expect(suggestGoogle(source, { category: 212, gender: "unisex", ageGroup: "adult" })).toBeNull();
  });
  it("reads only CJ product links", () => {
    expect(supplierWords("https://cjdropshipping.com/product/women-s-summer-dress--p-17054659.html")).toBe("women's summer dress");
    expect(supplierWords("https://example.com/product/women-dress-p-1.html")).toBeNull();
    expect(supplierWords(null)).toBeNull();
  });
});

describe("Google's own unfinished review", () => {
  it("isn't something to fix", () => {
    for (const issue of [{ description: "Pending initial review" }, { code: "pending_initial_policy_review_free_listings" }, { description: "Under review" }, { code: "image_link_processing_delays", description: "Image processing or experiencing delays" }, { description: "Pending image crawl" }, { code: "landing_page_pending_crawl" }]) {
      expect(waitingOnGoogle(issue)).not.toBeNull();
      expect(issueFix(issue)).toMatch(/^Nothing to do yet/);
    }
    for (const issue of [{ description: "Policy violation: request a review" }, { description: "Missing product review data" }, { code: "policy_violation" }, { description: "Low image quality" }, { description: "Image processing failed" }, { description: "Unable to process image" }, { description: "Invalid image [image link]" }]) expect(waitingOnGoogle(issue), JSON.stringify(issue)).toBeNull();
  });
});
