import { describe, expect, it } from "vitest";
import { applyToGallery, galleryFor, galleryLinkProblems, relinkGallery } from "../lib/product-gallery";
import { parseStorePage, StorePageError, type Media } from "../lib/store-page";

const STORE = "c9fdc8a4-3d95-4d43-97f2-b650386179d2";
const PRODUCT = "0b5e3c3e-6f4a-4f63-9a3c-1f0d3a1e2b77";
const prefix = `${STORE}/${PRODUCT}/`;
const photo = (name: string, value?: string): Media => ({
  path: `${prefix}media/${name}.webp`, kind: "image", alt: "", poster: null, ...(value ? { forOption: { name: "Color", value } } : {}),
});
const names = (list: Media[]) => list.map((entry) => entry.path.split("/").pop()!.replace(".webp", ""));
const heroWith = (media: unknown[]) => ({ version: 1, sections: [{ id: "hero", type: "hero", enabled: true, data: { headline: "Bag", media } }] });

describe("a product gallery linked to colours", () => {
  const gallery = [photo("flat"), photo("red-1", "Red"), photo("black-1", "Black"), photo("red-2", "Red"), photo("model")];

  it("leads with the chosen colour's photos and keeps every other photo browsable", () => {
    expect(names(galleryFor(gallery, { Color: "Red", Size: "M" }))).toEqual(["red-1", "red-2", "flat", "black-1", "model"]);
    expect(names(galleryFor(gallery, { Color: "Black" }))).toEqual(["black-1", "flat", "red-1", "red-2", "model"]);
  });

  it("keeps the gallery's order for a colour without photos of its own", () => {
    expect(names(galleryFor(gallery, { Color: "Brown" }))).toEqual(["flat", "red-1", "black-1", "red-2", "model"]);
    expect(names(galleryFor([photo("a"), photo("b")], {}))).toEqual(["a", "b"]);
  });

  it("shows all four photos when each is linked to its own colour", () => {
    const one = [photo("brown", "Brown"), photo("black", "Black"), photo("white", "White"), photo("red", "Red")];
    expect(names(galleryFor(one, { Color: "White" }))).toEqual(["white", "brown", "black", "red"]);
  });

  it("adds selected files, links or unlinks them, and stops at the gallery's limit", () => {
    const start = [photo("flat"), photo("red-1")];
    const files = [{ path: `${prefix}media/red-1.webp`, kind: "image" as const, poster: null }, { path: `${prefix}media/red-2.webp`, kind: "image" as const, poster: null }];
    const linked = applyToGallery(start, files, { name: "Color", value: "Red" }, 12);
    expect(names(linked.gallery)).toEqual(["flat", "red-1", "red-2"]);
    expect(linked.gallery.slice(1).every((entry) => entry.forOption?.value === "Red")).toBe(true);
    const unlinked = applyToGallery(linked.gallery, files.slice(0, 1), null, 12);
    expect(unlinked.gallery[1]).not.toHaveProperty("forOption");
    expect(applyToGallery(start, files, null, 2)).toMatchObject({ skipped: 1 });
  });

  it("saves the link with the page and refuses an oversized one", () => {
    const parsed = parseStorePage(heroWith([{ path: `${prefix}media/a.webp`, kind: "image", alt: "", forOption: { name: "Color", value: " Red " } }]), STORE, PRODUCT);
    const media = (parsed.sections[0].data as { media: Media[] }).media;
    expect(media[0].forOption).toEqual({ name: "Color", value: "Red" });
    const plain = parseStorePage(heroWith([{ path: `${prefix}media/a.webp`, kind: "image", alt: "" }]), STORE, PRODUCT);
    expect((plain.sections[0].data as { media: Media[] }).media[0]).not.toHaveProperty("forOption");
    expect(() => parseStorePage(heroWith([{ path: `${prefix}media/a.webp`, kind: "image", alt: "", forOption: { name: "Color", value: "x".repeat(61) } }]), STORE, PRODUCT)).toThrow(StorePageError);
  });
});

describe("keeping colour links meaningful", () => {
  it("names the problem when a photo is linked to an unnamed option or a choice that's gone", () => {
    const gallery: Media[] = [photo("flat"), { ...photo("brown"), forOption: { name: "", value: "Brown" } }, photo("red", "Red")];
    const { unnamed, stale } = galleryLinkProblems(gallery, [{ name: "", values: ["Brown"] }]);
    expect(unnamed).toEqual(["Gallery photo 2 is linked to “Brown”, but that option has no name yet. Name it (for example “Colour”) under Options on the Product tab."]);
    expect(stale[0]).toMatch(/^Gallery photo 3 is linked to Color: Red, which this product no longer offers/);
    expect(galleryLinkProblems(gallery.slice(2), [{ name: "Color", values: ["Red"] }])).toEqual({ unnamed: [], stale: [] });
  });

  it("follows an option's new name, and unlinks photos when a choice is removed", () => {
    const gallery = [photo("red", "Red"), photo("black", "Black"), photo("flat")];
    const renamed = relinkGallery(gallery, (link) => link.name === "Color" ? { ...link, name: "Colour" } : link);
    expect(renamed.map((entry) => entry.forOption?.name)).toEqual(["Colour", "Colour", undefined]);
    const pruned = relinkGallery(renamed, (link) => link.value === "Black" ? null : link);
    expect(pruned[1]).not.toHaveProperty("forOption");
    expect(pruned[0].forOption).toEqual({ name: "Colour", value: "Red" });
  });

  it("doesn't refuse a page over a half-made link", () => {
    const parsed = parseStorePage(heroWith([{ path: `${prefix}media/a.webp`, kind: "image", alt: "", forOption: { name: "", value: "Brown" } }]), STORE, PRODUCT);
    expect((parsed.sections[0].data as { media: Media[] }).media[0]).not.toHaveProperty("forOption");
  });
});
