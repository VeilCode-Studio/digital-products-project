import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { resetFakes, seedProduct, storageDownload } from "./fakes";
import { emailButton } from "../lib/email-button";
import { emailImage, emailImageUrl, EMAIL_IMAGE_WIDTH } from "../lib/email-images";
import { GET } from "../app/api/email-image/[productId]/[version]/route";
import { showcaseProducts } from "../lib/campaigns";
import { STORE_ID } from "../lib/store-config";

beforeEach(() => {
  resetFakes();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const bigPng = () => sharp({ create: { width: 2400, height: 1800, channels: 4, background: { r: 200, g: 40, b: 40, alpha: 0.5 } } }).png().toBuffer();

describe("email photos", () => {
  it("turns a large cover into a small JPEG on white, at an address that changes with the photo", async () => {
    const png = await bigPng();
    const product = seedProduct({ cover_path: "covers/kit.png", cover_type: "image/png" });
    storageDownload.mockResolvedValue({ data: new Blob([new Uint8Array(png)]), error: null });
    const jpeg = await emailImage(product.id);
    expect(jpeg).not.toBeNull();
    const meta = await sharp(jpeg!).metadata();
    expect(meta).toMatchObject({ format: "jpeg", width: EMAIL_IMAGE_WIDTH, hasAlpha: false });
    expect(jpeg!.length).toBeLessThan(png.length / 5);

    const a = emailImageUrl(product.id, "https://shop.example/cover/1");
    expect(a).toMatch(new RegExp(`/api/email-image/${product.id}/[0-9a-f]{12}$`));
    expect(emailImageUrl(product.id, "https://shop.example/cover/2")).not.toBe(a);

    const response = await GET(new Request(a), { params: Promise.resolve({ productId: product.id, version: a.split("/").pop()! }) });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/jpeg");
    expect(response.headers.get("CDN-Cache-Control")).toContain("immutable");
  });

  it("shows nothing for drafts, missing covers or odd addresses", async () => {
    const draft = seedProduct({ slug: "draft", status: "draft", cover_path: "covers/d.png", cover_type: "image/png" });
    expect(await emailImage(draft.id)).toBeNull();
    expect((await GET(new Request("https://x"), { params: Promise.resolve({ productId: "../x", version: "abc" }) })).status).toBe(404);
  });

  it("points showcase cards at the email photo, not the original upload", async () => {
    const product = seedProduct({ cover_path: "covers/kit.png", cover_type: "image/png" });
    const [card] = await showcaseProducts([product.id], STORE_ID);
    expect(card.image).toMatch(/\/api\/email-image\//);
  });
});

describe("email buttons", () => {
  it("puts the colour on a table cell and escapes the label and link", () => {
    const html = emailButton("Fish & <chips>", "https://shop.example/?a=1&b=2", { size: "small" });
    expect(html).toContain('bgcolor="#111111"');
    expect(html).toContain("Fish &amp; &lt;chips&gt;");
    expect(html).toContain('href="https://shop.example/?a=1&amp;b=2"');
    expect(html).toContain("color:#ffffff");
  });
});
