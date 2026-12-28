import { expect, test } from "vitest";
import { swatch } from "@/lib/swatches";

test("shades of one colour get their own circle", () => {
  for (const names of [["Navy Blue", "Light Blue", "Blue", "Dark Blue", "Sky Blue"], ["Light Gray", "Gray", "Dark Gray"], ["Light Brown", "Brown", "Dark Brown"], ["Red", "Wine Red"]]) {
    const colors = names.map(swatch);
    expect(new Set(colors).size).toBe(names.length);
    for (const color of colors) expect(color).toMatch(/^#[0-9a-f]{6}$/);
  }
});

test("plain and unknown names stay as they were", () => {
  expect(swatch("Black")).toBe("#111111");
  expect(swatch("Midnight Black")).toBe("#111111");
  expect(swatch("Navy")).toBe(swatch("Navy Blue"));
  for (const name of ["Apricot", "Bronze", "Dark khaki", "constructor", ""]) expect(swatch(name)).toBeNull();
});
