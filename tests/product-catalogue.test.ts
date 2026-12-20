import { describe, expect, it } from "vitest";
import { filterCatalogue, parseCatalogueFilters, type CatalogueItem } from "../lib/product-catalogue-shared";

const item = (id: string, type: CatalogueItem["type"], place: string, status: string, name = id): CatalogueItem =>
  ({ product: { id, name, slug: id, status } as CatalogueItem["product"], type, place, placeName: place });

const items = [
  item("guide", "digital", "standalone", "published", "Lead guide"),
  item("lamp", "physical", "standalone", "draft", "Glow lamp"),
  item("mug", "pod", "sf-1", "published", "Oak mug"),
];

describe("the products list filters", () => {
  it("reads filters from the address and ignores anything unknown", () => {
    expect(parseCatalogueFilters({ type: "pod", in: "sf-1", status: "draft", q: "  mug " })).toEqual({ type: "pod", place: "sf-1", status: "draft", q: "mug" });
    expect(parseCatalogueFilters({ type: "boats", status: "x" })).toEqual({ type: "all", place: "all", status: "all", q: "" });
  });
  it("combines type, place, status and search", () => {
    const all = parseCatalogueFilters({});
    expect(filterCatalogue(items, all)).toHaveLength(3);
    expect(filterCatalogue(items, { ...all, type: "pod" }).map((i) => i.product.id)).toEqual(["mug"]);
    expect(filterCatalogue(items, { ...all, place: "standalone", status: "published" }).map((i) => i.product.id)).toEqual(["guide"]);
    expect(filterCatalogue(items, { ...all, q: "LAMP" }).map((i) => i.product.id)).toEqual(["lamp"]);
  });
});
