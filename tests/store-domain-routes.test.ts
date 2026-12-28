import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { resetFakes, seedProduct, seedStorefront, state } from "./fakes";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: vi.fn(), delete: vi.fn() }), headers: async () => new Headers() }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (task: () => unknown) => { void task(); } }));

import { POST as popupsRoute } from "../app/api/popups/route";
import { proxy } from "../proxy";
import { domainPath } from "../lib/domain-rules";
import { siteDomainPath } from "../lib/site-domain-rules";
import { listSales, saveSale, startSale } from "../lib/sales";
import { starterSite } from "../lib/store-site";
import { STORE_ID } from "../lib/store-config";

const HOST = "https://claystudio.com";
beforeEach(() => { resetFakes(); vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true"); });

const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(path) ? [path] : []; });

it("lets shoppers reach every route a store's pages call, on the store's own domain", () => {
  // Only PodStore's own address serves these: a review is written there, from the link in its email.
  const platformOnly = ["/api/reviews"];
  const pages = [...files("components/catalog"), ...files("components/storefront"), ...files("components/site"), "components/storefront-popups.tsx", "components/affiliate-capture.tsx", "components/checkout-button.tsx"];
  const called = new Set(pages.flatMap((path) => [...readFileSync(path, "utf8").matchAll(/fetch\(\s*["'`](\/api\/(?!admin\/)[a-z0-9/-]+)/g)].map((match) => match[1])));
  expect(called).toContain("/api/popups");
  expect(called).toContain("/api/stock-alerts");
  expect([...called].filter((path) => !platformOnly.includes(path) && !siteDomainPath(path, STORE_ID))).toEqual([]);
  const single = { store_id: STORE_ID, kind: "physical", slug: "kit" };
  for (const path of ["/api/popups", "/api/stock-alerts", `/api/site-icon/store/${randomUUID()}/3771cbb454ea/32`]) expect(domainPath(path, single)).toBe(path);
  for (const path of [`/api/site-icon/site/${randomUUID()}/3771cbb454ea/180`, "/api/products/guide-1/cover/3/showcase/0"]) expect(siteDomainPath(path, STORE_ID)).toBe(path);
});

it("counts a sale's pop-up view made on the store's own domain", async () => {
  const product = seedProduct({ name: "Mug", price_amount: 4000 });
  const shop = seedStorefront({ ...starterSite("Clay", "catalog"), productIds: [product.id] }, STORE_ID);
  product.storefront_id = shop.id;
  state.workspace_apps = [{ store_id: STORE_ID, app_key: "popups" }] as never;
  state.store_domains.push({ id: randomUUID(), store_id: STORE_ID, storefront_id: shop.id, product_id: null, hostname: "claystudio.com", role: "primary", status: "active", connected_at: null, problem: null, verification: [], checked_at: null, created_at: "" });
  const draft = await saveSale({ storefrontId: shop.id, scope: "storefront", kind: "percent", value: 20, code: "CLAY20", startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + 86_400_000).toISOString(), parts: ["popup"] }, STORE_ID);
  await startSale({ id: draft.id, acknowledged: true }, STORE_ID);
  const send = () => ({ method: "POST", headers: { host: "claystudio.com", origin: HOST, "Content-Type": "application/json" }, body: JSON.stringify({ action: "view", storeId: STORE_ID, popupId: state.popup_campaigns[0].id }) });
  // Through the proxy first, as on the live site: this is where the view was lost.
  expect((await proxy(new NextRequest(`${HOST}/api/popups`, send()))).status).toBe(200);
  expect((await popupsRoute(new Request(`${HOST}/api/popups`, send()))).status).toBe(200);
  expect((await listSales(STORE_ID))[0].results).toMatchObject({ popupViews: 1, views: 1 });
});
