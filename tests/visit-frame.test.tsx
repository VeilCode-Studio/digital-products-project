import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedProduct, seedStorefront } from "./fakes";

const route = vi.hoisted(() => ({ segments: [] as string[] }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), usePathname: () => "/", useSelectedLayoutSegments: () => route.segments }));

import { FrameVisitor, VisitorTracker } from "../components/storefront/visitor-client";
import { ownPages } from "../lib/own-pages";
import { STORE_ID } from "../lib/store-config";
import { joinChoices } from "../lib/visitor";

const OTHER = randomUUID();
const tracker = (storefrontId: string | null, name: string) => <VisitorTracker site={{ storeId: STORE_ID, storefrontId, ask: true, landing: true }} platform name={name} ads={null} privacyHref="/privacy" choice={null} />;
/** A page inside the storefront's frame; a product sold outside it brings its own tracker. */
const page = (segments: string[], own: string[], ownTracker: boolean) => {
  route.segments = segments;
  return renderToStaticMarkup(<><main>{ownTracker && tracker(null, "Lamp")}</main><FrameVisitor ownPages={own}>{tracker(randomUUID(), "The Shop")}</FrameVisitor></>);
};
const asked = (html: string) => [...html.matchAll(/<\/strong>(.*?) would like/g)].map((match) => match[1]);

beforeEach(() => resetFakes());

describe("one visit notice per page", () => {
  const own = ["s/lamp", "p/guide"];
  it("leaves a product sold outside the storefront to its own store", () => {
    expect(asked(page(["s", "lamp"], own, true))).toEqual(["Lamp"]);
    expect(asked(page(["p", "guide"], own, true))).toEqual(["Lamp"]);
    expect(asked(page(["s", "lamp", "policies", "privacy"], own, true))).toEqual(["Lamp"]);
  });
  it("keeps the storefront's on its own pages and products", () => {
    for (const segments of [[], ["shop"], ["s", "chair"], ["p", "lamp"], ["collections", "lamp"]]) expect(asked(page(segments, own, false))).toEqual(["The Shop"]);
  });
});

it("lists only this workspace's published products outside its storefronts", async () => {
  const storefront = seedStorefront();
  seedProduct({ slug: "guide", kind: "digital", storefront_id: null });
  seedProduct({ slug: "sold-in-storefront", kind: "digital", storefront_id: storefront.id });
  seedProduct({ slug: "draft", kind: "digital", storefront_id: null, status: "draft" });
  seedProduct({ slug: "elsewhere", kind: "digital", storefront_id: null, store_id: OTHER });
  const pages = await ownPages(STORE_ID);
  expect(pages).toContain("p/guide");
  for (const slug of ["sold-in-storefront", "draft", "elsewhere"]) expect(pages.join()).not.toContain(slug);
});

it("counts a no to either store as a no on a privacy page that covers both", () => {
  expect([joinChoices("yes", "no"), joinChoices("no", null), joinChoices(null, "yes"), joinChoices("yes", null), joinChoices(null, null)]).toEqual(["no", "no", "yes", "yes", null]);
});
