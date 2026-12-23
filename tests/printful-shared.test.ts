import { describe, expect, it } from "vitest";
import { artworkProblem, fileSizeLabel, marginPercent, positionFor, printDpi, printfulSku, printQuality, printfulVariantId, sizesLeftOut, suggestedPrice } from "@/lib/printful-shared";
import { open, seal } from "@/lib/secret-box";

describe("printful SKUs", () => {
  it("round-trips a catalogue variant id", () => {
    expect(printfulVariantId(printfulSku(4012))).toBe(4012);
  });
  it("ignores other suppliers and junk", () => {
    expect(printfulVariantId("cj:123")).toBeNull();
    expect(printfulVariantId("printful:abc")).toBeNull();
    expect(printfulVariantId("printful:-3")).toBeNull();
    expect(printfulVariantId(null)).toBeNull();
  });
});

describe("sizes left out", () => {
  const variant = (id: number, color: string | null, size: string | null) => ({ id, name: `${id}`, color, size, colorCode: null, image: null });
  const price = { dtg: 900 };
  it("lists the other sizes of a mug and stops once they're all there", () => {
    const mug = { variants: [variant(1, "White", "11 oz"), variant(2, "White", "15 oz"), variant(3, "White", "20 oz")], prices: { 1: price, 2: price, 3: price } };
    expect(sizesLeftOut(mug, "dtg", [1]).map((v) => v.id)).toEqual([2, 3]);
    expect(sizesLeftOut(mug, "dtg", [1, 2, 3])).toEqual([]);
  });
  it("ignores colours that weren't chosen and sizes that can't be made", () => {
    const tee = { variants: [variant(1, "Black", "S"), variant(2, "Black", "M"), variant(3, "White", "S")], prices: { 1: price, 2: { embroidery: 900 }, 3: price } };
    expect(sizesLeftOut(tee, "dtg", [1])).toEqual([]);
  });
});

describe("artwork files", () => {
  it("accepts PNG and JPG up to 25 MB", () => {
    expect(artworkProblem({ type: "image/png", size: 25 * 1024 * 1024 })).toBeNull();
    expect(artworkProblem({ type: "image/jpeg", size: 1 })).toBeNull();
  });
  it("says why a file can't be printed", () => {
    expect(artworkProblem({ type: "image/svg+xml", size: 10 })).toContain("PNG or JPG");
    expect(artworkProblem({ type: "image/png", size: 0 })).toContain("empty");
    expect(artworkProblem({ type: "image/png", size: 30 * 1024 * 1024 })).toBe("This file is 30.0 MB. Print files can be up to 25 MB.");
  });
  it("grades resolution and labels sizes", () => {
    expect([149, 150, 299, 300].map(printQuality)).toEqual(["low", "good", "good", "excellent"]);
    expect([200, 2048, 3 * 1024 * 1024].map(fileSizeLabel)).toEqual(["1 KB", "2 KB", "3.0 MB"]);
  });
});

describe("positionFor", () => {
  const area = { width: 12, height: 16 };
  it("centres the artwork horizontally at the chosen scale", () => {
    expect(positionFor(area, 0.5, 0, 1)).toEqual({ width: 6, height: 6, left: 3, top: 0 });
  });
  it("moves the artwork down with the offset", () => {
    expect(positionFor(area, 0.5, 1, 1).top).toBe(10);
  });
  it("shrinks tall artwork to fit the print area's height", () => {
    const p = positionFor(area, 1, 0, 2);
    expect(p.height).toBe(16);
    expect(p.width).toBe(8);
    expect(p.left).toBe(2);
  });
  it("clamps bad input", () => {
    const p = positionFor(area, Number.NaN, 5, -1);
    expect(p.width).toBe(12);
    expect(p.top).toBeGreaterThanOrEqual(0);
  });
});

describe("pricing", () => {
  it("suggests a .99 price that leaves at least the margin", () => {
    const price = suggestedPrice(1295);
    expect(price % 100).toBe(99);
    expect(marginPercent(price, 1295)).toBeGreaterThanOrEqual(40);
  });
  it("reports margin and dpi", () => {
    expect(marginPercent(2000, 1500)).toBe(25);
    expect(marginPercent(0, 100)).toBeNull();
    expect(printDpi(3000, { width: 10, height: 10, top: 0, left: 0 })).toBe(300);
  });
});

describe("secret box", () => {
  it("opens what it sealed, only with the same secret and purpose", () => {
    const sealed = seal("token-value", "secret-one", "printful-token");
    expect(sealed.startsWith("v1.")).toBe(true);
    expect(sealed).not.toContain("token-value");
    expect(open(sealed, "secret-one", "printful-token")).toBe("token-value");
    expect(open(sealed, "secret-two", "printful-token")).toBeNull();
    expect(open(sealed, "secret-one", "other")).toBeNull();
    expect(open("v1.garbage", "secret-one", "printful-token")).toBeNull();
  });
});
