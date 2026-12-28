import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OUTLINES } from "@/components/admin-skeletons";

// Every admin page needs a loading outline shaped like itself, on a direct load and from the moment its link is clicked.
const roots = ["app/admin/(workspace)", "app/admin/platform", "app/admin/customers"];
const pages = roots.flatMap((root) => readdirSync(root, { recursive: true, encoding: "utf8" })
  .concat("").map((entry) => join(root, entry).replaceAll("\\", "/"))
  .filter((dir) => existsSync(join(dir, "page.tsx"))));
const address = (dir: string) => dir.replace("app/admin/(workspace)/(overview)", "app/admin").replace("app/admin/(workspace)", "app/admin").replace("app", "").replace(/\/$/, "");
// Old addresses that only redirect.
const redirects = ["/admin/go-live", "/admin/tracking"];
const listed = pages.filter((dir) => !redirects.includes(address(dir)) && !address(dir).includes("[") && !address(dir).startsWith("/admin/products/"));

describe("admin loading outlines", () => {
  it("has an outline for every page reached by a link", () => {
    expect(listed.map(address).filter((path) => !OUTLINES[path])).toEqual([]);
  });
  it("has a loading file for every workspace page", () => {
    // Platform controls draws its own frame, so a loading file would show without the sidebar.
    const needed = pages.filter((dir) => !redirects.includes(address(dir)) && address(dir) !== "/admin/platform" && !address(dir).startsWith("/admin/products/"));
    expect(needed.filter((dir) => !existsSync(join(dir, "loading.tsx"))).map(address)).toEqual([]);
  });
});
