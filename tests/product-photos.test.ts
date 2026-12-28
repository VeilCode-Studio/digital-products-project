import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedPhysicalStore, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { pagePhotos, productPhotoUrl } from "../lib/product-photos";
import { GET } from "../app/product-photos/[...path]/route";
import { GET as storeFeed } from "../app/feeds/stores/[file]/route";
import robots from "../app/robots";
import { config } from "../proxy";

const PATH = `${STORE_ID}/glow-lamp/media/black.webp`;
const ask = (path: string) => GET(new Request("https://shop.example/x"), { params: Promise.resolve({ path: path.split("/") }) });
const storage = vi.fn();

beforeEach(() => {
  resetFakes();
  storage.mockReset().mockImplementation(async () => new Response("photo", { headers: { "content-type": "image/webp", "content-length": "5", "x-robots-tag": "none", "cache-control": "private, no-cache", "set-cookie": "a=b" } }));
  vi.stubGlobal("fetch", storage);
});
afterEach(() => vi.unstubAllGlobals());

describe("product photos for search engines", () => {
  it("serve a published product's photo without the instruction not to list it", async () => {
    seedPhysicalStore();
    const answer = await ask(PATH);
    expect(answer.status).toBe(200);
    expect(await answer.text()).toBe("photo");
    expect(answer.headers.get("content-type")).toBe("image/webp");
    expect(answer.headers.get("x-robots-tag")).toBeNull();
    expect(answer.headers.get("set-cookie")).toBeNull();
    expect(answer.headers.get("cache-control")).toBe("public, max-age=86400");
    expect(String(storage.mock.calls[0][0])).toMatch(new RegExp(`/storage/v1/object/public/storefront/${PATH}$`));
  });

  it("don't serve drafts, another workspace's product or anything but product photos", async () => {
    seedPhysicalStore({ status: "draft" });
    expect((await ask(PATH)).status).toBe(404);
    resetFakes();
    seedPhysicalStore();
    for (const path of [PATH.replace(STORE_ID, "11111111-1111-4111-8111-111111111111"), `${STORE_ID}/site/a.png`, `${STORE_ID}/glow-lamp/media/clip.mp4`, `${STORE_ID}/glow-lamp/media/../../x.png`, `${STORE_ID}/glow-lamp/media/a.svg`])
      expect((await ask(path)).status).toBe(404);
    expect(storage).not.toHaveBeenCalled();
  });

  it("tell crawlers to come back when storage has a problem, and that a missing photo is gone", async () => {
    seedPhysicalStore();
    storage.mockResolvedValueOnce(new Response("", { status: 500 }));
    const down = await ask(PATH);
    expect([down.status, down.headers.get("cache-control")]).toEqual([503, "no-store"]);
    storage.mockResolvedValueOnce(new Response("", { status: 400 }));
    expect((await ask(PATH)).status).toBe(404);
  });

  it("use the shop's own domain", () => {
    expect(productPhotoUrl(PATH, "https://shop.example/s/lamp?variant=1")).toBe(`https://shop.example/product-photos/${PATH}`);
    expect(productPhotoUrl("odd path.png", "https://shop.example")).toContain("/storage/v1/object/public/storefront/odd path.png");
  });

  it("fall back to the options' photos when a product has no gallery", () => {
    const store = (media: object[], images: (string | null)[]) => ({ product: { name: "Trousers" }, variants: images.map((image) => ({ image })), page: { sections: [{ type: "hero", data: { media } }] } }) as unknown as Parameters<typeof pagePhotos>[0];
    expect(pagePhotos(store([], ["red.jpg", "red.jpg", null, "blue.jpg"]))).toEqual([{ path: "red.jpg", alt: "Trousers" }, { path: "blue.jpg", alt: "Trousers" }]);
    expect(pagePhotos(store([{ kind: "video", path: "v.mp4", alt: "" }, { kind: "image", path: "main.jpg", alt: "Front" }], ["main.jpg", "red.jpg"])))
      .toEqual([{ path: "main.jpg", alt: "Front" }, { path: "red.jpg", alt: "Trousers" }]);
    expect(pagePhotos(store([], [null]))).toEqual([]);
  });

  it("are what the feeds list, and nothing there points at storage", async () => {
    seedPhysicalStore();
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "seo" });
    const xml = await (await storeFeed(new Request("https://delivery.example.com/x"), { params: Promise.resolve({ file: "glow-lamp.xml" }) })).text();
    expect(xml).toContain(`<g:image_link>https://delivery.example.com/product-photos/${PATH}</g:image_link>`);
    expect(xml).not.toContain("/storage/v1/");
  });

  it("are open to crawlers and answered on every shop's domain", async () => {
    const rules = [(await robots()).rules].flat();
    for (const path of rules.flatMap((rule) => rule.disallow ?? [])) expect(`/product-photos/${PATH}`.startsWith(path)).toBe(false);
    const matcher = new RegExp(`^${config.matcher[0].source}$`);
    expect(matcher.test(`/product-photos/${PATH}`)).toBe(false);
    expect(matcher.test("/shop")).toBe(true);
  });
});
