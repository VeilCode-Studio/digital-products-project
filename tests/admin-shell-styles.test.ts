import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Platform controls and Customers sit outside the workspace layout, so a style that layout loads is missing there.
describe("admin frame styles", () => {
  it("the workspace search loads its own stylesheet", () => {
    expect(readFileSync("components/global-search.tsx", "utf8")).toContain('import "@/app/admin/search.css";');
  });
});
