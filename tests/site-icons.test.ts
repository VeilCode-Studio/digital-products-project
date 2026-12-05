import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { resetFakes, seedProduct, seedStorefront, storageDownload } from "./fakes";
import { brandIconSource, iconMetadata, iconVersion, inkOn, monogramLetter, siteIcon } from "../lib/site-icons";
import { GET } from "../app/api/site-icon/[kind]/[id]/[version]/[size]/route";
import { generateMetadata as singleStoreIcons } from "../app/s/[slug]/layout";
import { parseStoreSite, starterSite } from "../lib/store-site";
import { BrandError, parseBrand } from "../lib/store-themes";
import { STORE_ID } from "../lib/store-config";

beforeEach(() => {
  resetFakes();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const logoPng = () => sharp({ create: { width: 900, height: 400, channels: 4, background: { r: 20, g: 90, b: 200, alpha: 0.6 } } }).png().toBuffer();
const icon = (kind: string, id: string, size: string, version = "latest") =>
  GET(new Request("https://x"), { params: Promise.resolve({ kind, id, version, size }) });

describe("brand tab icons", () => {
  it("draws a monogram letter that reads on the brand colour", () => {
    expect(monogramLetter("  morrow & thread")).toBe("M");
    expect(monogramLetter("9 Lives")).toBe("9");
    expect(monogramLetter("—")).toBe("S");
    expect(inkOn("#ffffff")).toBe("#111111");
    expect(inkOn("#1c3fd6")).toBe("#ffffff");
  });

  it("gives every version of an icon its own address", () => {
    const source = { path: null, name: "Morrow", accent: "#111111" };
    expect(iconVersion({ ...source, accent: "#2b59ff" })).not.toBe(iconVersion(source));
    const icons = iconMetadata("site", "abc", source) as { icon: { url: string }[]; apple: { url: string }[] };
    expect(icons.icon[0].url).toBe(`/api/site-icon/site/abc/${iconVersion(source)}/32`);
    expect(icons.apple[0].url).toMatch(/\/180$/);
  });

  it("uses the storefront's own tab icon, transparent in tabs and on white for home screens", async () => {
    const site = { ...starterSite("Morrow", "catalog"), faviconPath: `${STORE_ID}/site/${randomUUID()}.png` };
    const shop = seedStorefront(parseStoreSite(site));
    storageDownload.mockResolvedValue({ data: new Blob([new Uint8Array(await logoPng())]), error: null });
    const tab = await siteIcon("site", shop.id, 32);
    expect(await sharp(tab!).metadata()).toMatchObject({ format: "png", width: 32, height: 32, hasAlpha: true });
    const home = await siteIcon("site", shop.id, 180);
    expect(await sharp(home!).metadata()).toMatchObject({ width: 180, height: 180, hasAlpha: false });
    expect(storageDownload).toHaveBeenCalledWith(site.faviconPath);
  });

  it("falls back to a monogram on the brand colour when there is no icon or logo", async () => {
    const shop = seedStorefront(starterSite("Morrow", "catalog"));
    const response = await icon("site", shop.id, "192");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=3600");
    const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    expect(meta).toMatchObject({ width: 192, height: 192 });
    expect(storageDownload).not.toHaveBeenCalled();
  });

  it("serves nothing for unpublished brands or odd addresses", async () => {
    const draft = seedStorefront(starterSite("Hidden", "catalog"), STORE_ID, false);
    expect((await icon("site", draft.id, "32")).status).toBe(404);
    expect((await icon("site", draft.id, "64")).status).toBe(404);
    expect((await icon("theirs", draft.id, "32")).status).toBe(404);
    expect((await icon("site", "../x", "32")).status).toBe(404);
  });

  it("gives a single-product store its brand's icon, and leaves a storefront's products to the storefront", async () => {
    const tote = seedProduct({ slug: "tote", name: "Tote", kind: "physical", brand: { name: "Carry Co", accent: "#2b59ff" } as never });
    const metadata = await singleStoreIcons({ params: Promise.resolve({ slug: "tote" }) });
    const icons = metadata.icons as { apple: { url: string }[] };
    expect(icons.apple[0].url).toMatch(new RegExp(`^/api/site-icon/store/${tote.id}/[0-9a-f]{12}/180$`));
    expect(brandIconSource({ name: "", logoPath: "x/logo.png" }, "Tote")).toEqual({ path: "x/logo.png", name: "Tote", accent: "#111111" });

    const shop = seedStorefront();
    seedProduct({ slug: "inside", kind: "physical", storefront_id: shop.id });
    expect(await singleStoreIcons({ params: Promise.resolve({ slug: "inside" }) })).toEqual({});
  });

  it("only accepts a store's own upload as its tab icon", () => {
    const product = randomUUID();
    expect(parseBrand({ faviconPath: `${STORE_ID}/${product}/icon.png` }, STORE_ID, product).faviconPath).toBe(`${STORE_ID}/${product}/icon.png`);
    expect(() => parseBrand({ faviconPath: "https://evil.example/icon.png" }, STORE_ID, product)).toThrow(BrandError);
    expect(parseBrand({}, STORE_ID, product)).not.toHaveProperty("faviconPath");
  });
});
