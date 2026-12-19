import { describe, expect, it } from "vitest";
import { ideaSource } from "../lib/research.types";

const idea = (over: Partial<Parameters<typeof ideaSource>[0]> = {}) => ({ notes: null, ads: [], supplier: null, ...over });

describe("where a research idea came from", () => {
  it("reads a saved Pinterest trend from its note", () => {
    expect(ideaSource(idea({ notes: "From Pinterest Trends (search trend, US), saved 2026-12-19." }))).toBe("pinterest");
  });
  it("reads Meta from a Meta ad and CJ from a CJ supplier", () => {
    expect(ideaSource(idea({ ads: [{ source: "manual" }, { source: "meta" }] }))).toBe("meta");
    expect(ideaSource(idea({ supplier: { source: "cj" } }))).toBe("cj");
  });
  it("calls everything else the owner's own idea", () => {
    expect(ideaSource(idea({ notes: "Saw it on TikTok", ads: [{ source: "manual" }], supplier: { source: "manual" } }))).toBe("own");
  });
});
