import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// lib/ads-tracking.ts reads the database and is server-only: a client component may import its types, never its values.
// Type-checking and unit tests can't see this; only the production build fails, so it is checked here.
describe("Ads tracking client components", () => {
  it("only import types from the server-only data module", () => {
    for (const file of readdirSync("components/tracking").filter((name) => name.endsWith(".tsx"))) {
      const source = readFileSync(`components/tracking/${file}`, "utf8");
      if (!source.startsWith('"use client"')) continue;
      for (const match of source.matchAll(/import\s+([^;]+?)\s+from\s+"@\/lib\/ads-tracking";/g)) {
        expect(match[1], `${file} imports a value from lib/ads-tracking`).toMatch(/^type\s/);
      }
    }
  });
});
