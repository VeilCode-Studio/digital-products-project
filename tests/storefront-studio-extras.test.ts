import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, signedUpload, state, storageInfo, storageRemove } from "./fakes";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined), set: vi.fn(), delete: vi.fn() }),
  headers: async () => new Headers({ host: "delivery.example.com" }),
}));

import { DELETE as deleteSaved, GET as listSaved, POST as saveSaved } from "../app/api/admin/site/sections/route";
import { POST as videoRoute } from "../app/api/admin/site/video/route";
import { adaptSection, parseSavedSection, parseStoreSite, socialUrl, starterSite, type StoreSite } from "../lib/store-site";
import { siteImagePaths } from "../lib/storefronts";
import { STORE_ID } from "../lib/store-config";
import { FEATURE_LOG } from "../lib/feature-log";

// Video blocks, Show on, header and footer layouts, social links and the saved-block library.

const ORIGIN = "https://delivery.example.com";
const post = (route: (req: Request) => Promise<Response>, path: string, body: unknown) =>
  route(new Request(`${ORIGIN}${path}`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }));
const video = (name = "mp4") => `${STORE_ID}/site/${randomUUID()}.${name}`;
const photo = (store = STORE_ID) => `${store}/site/${randomUUID()}.jpg`;
const site = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ ...starterSite("Hearth", "catalog", ""), ...extra });

beforeEach(() => {
  resetFakes();
  jar.clear();
  jar.set("veilcode_owner", "owner-token");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("block videos and screens", () => {
  it("lets the hero, banner and photo-with-text blocks play a video, and no other block", () => {
    const path = video();
    const parsed = parseStoreSite(site({ sections: [{ id: "hero", type: "hero", enabled: true, title: "Hi", text: "", videoPath: path }] }));
    expect(parsed.sections[0].videoPath).toBe(path);
    expect(siteImagePaths(parsed)).toContain(path);
    expect(() => parseStoreSite(site({ sections: [{ id: "s", type: "story", enabled: true, title: "", text: "x", videoPath: path }] }))).toThrow(/video/);
    expect(() => parseStoreSite(site({ sections: [{ id: "h", type: "hero", enabled: true, title: "", text: "", videoPath: `${STORE_ID}/site/x.mov` }] }))).toThrow(/video/);
    expect(() => parseStoreSite(site({ sections: [{ id: "h", type: "hero", enabled: true, title: "", text: "", videoPath: photo() }] }))).toThrow(/video/);
  });

  it("keeps a block's screen setting and rejects unknown ones", () => {
    const parsed = parseStoreSite(site({ sections: [{ id: "f", type: "faq", enabled: true, title: "Q", text: "", show: "mobile" }] }));
    expect(parsed.sections[0].show).toBe("mobile");
    expect(() => parseStoreSite(site({ sections: [{ id: "f", type: "faq", enabled: true, title: "Q", text: "", show: "tv" }] }))).toThrow(/screen/);
  });
});

describe("header, footer and social links", () => {
  it("stores only layouts that differ from the default and rejects unknown ones", () => {
    const base = starterSite("Hearth", "catalog", "");
    const parsed = parseStoreSite({ ...base, look: { ...base.look, headerLayout: "centered", footerLayout: "statement", stickyHeader: false } });
    expect(parsed.look).toMatchObject({ headerLayout: "centered", footerLayout: "statement", stickyHeader: false });
    const plain = parseStoreSite({ ...base, look: { ...base.look, headerLayout: "classic", footerLayout: "columns", stickyHeader: true } });
    expect(plain.look).not.toHaveProperty("headerLayout");
    expect(plain.look).not.toHaveProperty("footerLayout");
    expect(plain.look).not.toHaveProperty("stickyHeader");
    expect(() => parseStoreSite({ ...base, look: { ...base.look, headerLayout: "sideways" } })).toThrow();
  });

  it("accepts profile addresses only on each network's own site, and drops blank rows", () => {
    expect(socialUrl("instagram", "instagram.com/hearth")).toBe("https://instagram.com/hearth");
    expect(socialUrl("instagram", "https://www.instagram.com/hearth")).toBe("https://www.instagram.com/hearth");
    expect(socialUrl("instagram", "https://instagram.com.evil.example/hearth")).toBeNull();
    expect(socialUrl("tiktok", "javascript:alert(1)")).toBeNull();
    expect(socialUrl("x", "https://user:pw@x.com/hearth")).toBeNull();
    const parsed = parseStoreSite(site({
      social: [{ network: "instagram", url: "instagram.com/hearth" }, { network: "tiktok", url: "  " }],
      footerNote: "Made in Lisbon.",
    }));
    expect(parsed.social).toEqual([{ network: "instagram", url: "https://instagram.com/hearth" }]);
    expect(parsed.footerNote).toBe("Made in Lisbon.");
    expect(() => parseStoreSite(site({ social: [{ network: "instagram", url: "example.com/me" }] }))).toThrow(/Instagram/);
    expect(() => parseStoreSite(site({ social: [{ network: "toString", url: "x.com/a" }] }))).toThrow(/social network/);
    expect(() => parseStoreSite(site({ social: [{ network: "x", url: "x.com/a" }, { network: "x", url: "x.com/b" }] }))).toThrow(/unique/);
  });
});

describe("saved blocks", () => {
  const block = (extra: Record<string, unknown> = {}) => ({
    id: "feature-1",
    type: "feature",
    enabled: true,
    title: "Made to last",
    text: "Oak, oiled by hand.",
    imagePath: photo(),
    button: { label: "Shop chairs", target: "collection:chairs" },
    tone: "dark",
    ...extra,
  });

  it("only keeps photos and videos from this workspace", () => {
    expect(parseSavedSection(block(), STORE_ID).tone).toBe("dark");
    expect(() => parseSavedSection(block({ imagePath: photo(randomUUID()) }), STORE_ID)).toThrow(/image/);
    expect(() => parseSavedSection(block({ videoPath: `${randomUUID()}/site/${randomUUID()}.mp4` }), STORE_ID)).toThrow(/video/);
    expect(() => parseSavedSection(block({ button: { label: "Go", target: "https://evil.example" } }), STORE_ID)).toThrow(/link/);
  });

  it("fits a saved block to another storefront, falling back to the shop for links it doesn't have", () => {
    const other = parseStoreSite(site({ productIds: ["oak-chair"] })) as StoreSite;
    const fitted = adaptSection(
      parseSavedSection(
        block({
          type: "gallery",
          enabled: false,
          items: [
            { title: "Chair", text: "", imagePath: photo(), target: "product:oak-chair" },
            { title: "Gone", text: "", imagePath: photo(), target: "product:sold-out" },
          ],
        }),
        STORE_ID,
      ),
      other,
      "gallery-new",
    );
    expect(fitted).toMatchObject({ id: "gallery-new", enabled: true, button: { label: "Shop chairs", target: "shop" } });
    expect(fitted.items![0].target).toBe("product:oak-chair");
    expect(fitted.items![1]).not.toHaveProperty("target");
    expect(parseStoreSite({ ...other, sections: [fitted] }).sections[0].id).toBe("gallery-new");
  });

  it("saves, lists and deletes blocks for the signed-in workspace only", async () => {
    const saved = await post(saveSaved, "/api/admin/site/sections", { name: "  Oak   feature ", section: block() });
    expect(saved.status).toBe(200);
    const { saved: row } = await saved.json();
    expect(row.name).toBe("Oak feature");
    state.saved_sections.push({ id: randomUUID(), store_id: randomUUID(), name: "Someone else's", section: block(), created_at: new Date().toISOString() });
    const listed = await (await listSaved()).json();
    expect(listed.sections.map((s: { name: string }) => s.name)).toEqual(["Oak feature"]);
    const removed = await deleteSaved(new Request(`${ORIGIN}/api/admin/site/sections?id=${row.id}`, { method: "DELETE", headers: { origin: ORIGIN } }));
    expect(removed.status).toBe(200);
    expect(state.saved_sections.filter((s) => s.store_id === STORE_ID)).toHaveLength(0);
    expect((await post(saveSaved, "/api/admin/site/sections", { name: "", section: block() })).status).toBe(400);
    jar.clear();
    expect((await listSaved()).status).toBe(401);
  });

  it("refuses requests from other sites", async () => {
    const response = await saveSaved(new Request(`${ORIGIN}/api/admin/site/sections`, {
      method: "POST",
      headers: { "Content-Type": "application/json", origin: "https://evil.example" },
      body: JSON.stringify({ name: "x", section: block() }),
    }));
    expect(response.status).toBe(403);
  });
});

describe("video uploads", () => {
  it("hands out an upload address only for MP4 or WebM within the size limit", async () => {
    signedUpload.mockResolvedValue({ data: { signedUrl: "https://example.supabase.co/upload" }, error: null });
    const ok = await post(videoRoute, "/api/admin/site/video", { action: "prepare", filename: "loop.mp4", size: 5_000_000 });
    expect(ok.status).toBe(200);
    expect((await ok.json()).path).toMatch(new RegExp(`^${STORE_ID}/site/[0-9a-f-]{36}\\.mp4$`));
    expect((await post(videoRoute, "/api/admin/site/video", { action: "prepare", filename: "clip.mov", size: 5_000 })).status).toBe(400);
    expect((await post(videoRoute, "/api/admin/site/video", { action: "prepare", filename: "big.mp4", size: 90_000_000 })).status).toBe(400);
    expect((await post(videoRoute, "/api/admin/site/video", { action: "prepare", filename: "still.jpg", size: 5_000 })).status).toBe(400);
  });

  it("keeps a real video and removes an upload that isn't one", async () => {
    const path = video();
    storageInfo.mockResolvedValue({ data: { size: 4096, contentType: "video/mp4" }, error: null });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new TextEncoder().encode("<html>not a video</html>"), { status: 206 })));
    expect((await post(videoRoute, "/api/admin/site/video", { action: "confirm", path })).status).toBe(400);
    expect(storageRemove).toHaveBeenCalledWith([path]);
    const mp4 = new Uint8Array(16);
    mp4.set(new TextEncoder().encode("ftypisom"), 4);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(mp4, { status: 206 })));
    const confirmed = await post(videoRoute, "/api/admin/site/video", { action: "confirm", path });
    expect(confirmed.status).toBe(200);
    expect((await post(videoRoute, "/api/admin/site/video", { action: "confirm", path: `${randomUUID()}/site/${randomUUID()}.mp4` })).status).toBe(400);
    vi.unstubAllGlobals();
  });
});

it("lists the new studio features in the feature log", () => {
  const names = FEATURE_LOG.map((entry) => entry.name);
  for (const name of ["Video on homepage blocks", "Header and footer layouts", "Saved blocks", "Show blocks on phones or computers only"])
    expect(names).toContain(name);
});
