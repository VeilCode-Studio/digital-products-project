import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Mona Sans, the admin's font, swaps to monospace digits with a slashed zero under tabular figures.
// Admin styles keep its normal figures; storefronts (other fonts) are free to use them.
const ADMIN_ROOTS = ["app/admin", "components/analytics", "components/ui", "components/store-editor", "components/connections", "components/products"];
const ADMIN_FILES = ["app/admin-theme.css", "app/admin-ui.css", "components/date-time-field.css", "components/digital-gallery-editor.css", "components/seo/search-settings.css"];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : /\.(css|tsx)$/.test(name) ? [path] : [];
  });
}

describe("admin numerals", () => {
  it("never asks Mona Sans for tabular figures", () => {
    const files = [...ADMIN_ROOTS.flatMap((root) => walk(root)), ...ADMIN_FILES];
    const offenders = files.filter((file) => /tabular-nums|["']tnum["']/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });
});
