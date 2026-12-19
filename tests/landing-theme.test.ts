import { describe, expect, it } from "vitest";
import { isLandingTheme, LANDING_THEMES } from "../lib/landing-theme-options";

describe("landing themes", () => {
  it("offers classic, Studio Dark and Studio Light", () => {
    expect(Object.keys(LANDING_THEMES)).toEqual(["classic", "dark", "light"]);
  });
  it("accepts only known themes", () => {
    expect(isLandingTheme("dark")).toBe(true);
    expect(isLandingTheme("toString")).toBe(false);
    expect(isLandingTheme("neon")).toBe(false);
    expect(isLandingTheme(undefined)).toBe(false);
  });
});
