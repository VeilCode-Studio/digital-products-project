import { describe, expect, it } from "vitest";
import { helpFor, highestLikelyRate, isVisitSource, weakestStep, type PathCounts } from "../lib/visit-path";

const path = (visits: number, viewed: number, added: number, checkouts: number, paid: number): PathCounts => ({ visits, viewed, added, checkouts, paid });

describe("the biggest drop", () => {
  it("won't judge fewer than 100 visits, however bad they look", () => {
    expect(weakestStep(path(99, 0, 0, 0, 0), null)).toEqual({ kind: "few", from: 99, needed: 100 });
    expect(weakestStep(path(500, 99, 0, 0, 0), null, "viewed")).toMatchObject({ kind: "few", from: 99 });
  });
  it("names the step furthest below the rule of thumb", () => {
    expect(weakestStep(path(1000, 150, 12, 6, 3), null)).toMatchObject({ kind: "drop", step: "viewed", from: 1000, reached: 150, basis: "typical", compared: 0.5 });
    expect(weakestStep(path(1000, 600, 5, 3, 2), null)).toMatchObject({ kind: "drop", step: "added" });
    expect(weakestStep(path(5000, 3000, 200, 20, 10), null)).toMatchObject({ kind: "drop", step: "checkouts" });
  });
  it("doesn't blame a step that could be low by chance", () => {
    // 2 of 3 carts left: far below the rule, but three people prove nothing.
    expect(weakestStep(path(200, 120, 8, 3, 0), null)).toEqual({ kind: "steady" });
    expect(highestLikelyRate(0, 3)).toBeGreaterThan(0.5);
    expect(highestLikelyRate(0, 1000)).toBeLessThan(0.01);
    expect(highestLikelyRate(0, 0)).toBe(1);
  });
  it("compares a store with its own earlier results once they rest on enough visits", () => {
    const earlier = path(2000, 1600, 200, 120, 70), now = path(1000, 500, 60, 36, 20);
    expect(weakestStep(now, earlier)).toMatchObject({ kind: "drop", step: "viewed", basis: "own", compared: 0.8 });
    expect(weakestStep(now, path(50, 40, 5, 3, 2))).toEqual({ kind: "steady" });
  });
  it("says nothing stands out for a healthy store, and copes with a step nobody reached", () => {
    expect(weakestStep(path(1000, 520, 40, 22, 11), null)).toEqual({ kind: "steady" });
    expect(weakestStep(path(1000, 0, 0, 0, 0), null)).toMatchObject({ kind: "drop", step: "viewed", reached: 0 });
  });
  it("links to the tool that helps, and to the product itself when the report is about one", () => {
    expect(helpFor("added", { id: "lamp" }).tools[0].href).toBe("/admin/products/lamp");
    expect(helpFor("few").tools.map((tool) => tool.href)).toContain("/admin/channels");
  });
  it("knows which sources a visit can have", () => {
    expect(isVisitSource("tiktok")).toBe(true);
    for (const source of ["popup", "discount", "untracked", "nonsense"]) expect(isVisitSource(source)).toBe(false);
  });
});
