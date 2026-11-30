import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
const result = await build({
  entryPoints: ["components/mcp/storefront-preview.tsx"],
  bundle: true,
  write: false,
  outdir: "widget",
  format: "iife",
  platform: "browser",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  alias: {
    "@": resolve("."),
    "next/image": resolve("components/mcp/preview-image.tsx"),
    "next/link": resolve("components/mcp/preview-link.tsx"),
  },
});
const js = result.outputFiles
  .find((f) => f.path.endsWith(".js"))
  .text.replace(/<\/script/gi, "<\\/script");
const css = result.outputFiles.find((f) => f.path.endsWith(".css"))?.text ?? "";
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Storefront preview</title><style>${css}</style></head><body><div id="root"></div><script>${js}</script></body></html>`;
await writeFile(
  "lib/mcp/storefront-widget.generated.json",
  JSON.stringify({ html }),
);
const pkg = JSON.parse(await readFile("package.json", "utf8"));
console.log(`Built storefront preview for ${pkg.name}`);
