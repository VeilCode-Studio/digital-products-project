import { readdirSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, state } from "./fakes";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }),
  headers: async () => new Headers({ host: "delivery.example.com" }),
}));

import { POST as appsRoute } from "../app/api/admin/apps/route";
import { POST as giftCardsRoute } from "../app/api/admin/gift-cards/route";
import { POST as affiliatesRoute } from "../app/api/admin/affiliates/route";
import { GET as viaRedirect } from "../app/via/[code]/route";
import { APP_KEYS, APP_NAV, APPS, withApps } from "../lib/apps";
import { installedApps } from "../lib/workspace-apps";
import { findActiveAffiliate, tagCheckoutAffiliate } from "../lib/affiliates";
import { parseStoreSite, starterSite } from "../lib/store-site";
import { FEATURE_LOG } from "../lib/feature-log";
import { STORE_ID } from "../lib/store-config";
import type { Checkout } from "../lib/catalog.types";

const ORIGIN = "https://delivery.example.com";
const json = (route: (req: Request) => Promise<Response>, path: string) => (body: unknown) =>
  route(new Request(`${ORIGIN}${path}`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }));
const apps = json(appsRoute, "/api/admin/apps");
const giftCards = json(giftCardsRoute, "/api/admin/gift-cards");
const affiliates = json(affiliatesRoute, "/api/admin/affiliates");

beforeEach(() => {
  resetFakes();
  jar.clear();
  jar.set("veilcode_owner", "owner-token");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("the app catalog", () => {
  it("describes every app, and the database accepts exactly these keys", () => {
    for (const key of APP_KEYS) {
      const app = APPS[key];
      expect(app.name && app.tagline && app.stops && app.keeps).toBeTruthy();
      expect(app.adds.length).toBeGreaterThan(0);
      expect(app.setup.href).toMatch(/^\/admin\//);
    }
    // The database accepts exactly these apps: the newest migration that sets the list wins.
    const lists = readdirSync("supabase/migrations").sort()
      .map((file) => readFileSync(`supabase/migrations/${file}`, "utf8").match(/app_key in \(([^)]*)\)/)?.[1])
      .filter((list): list is string => !!list);
    const allowed = [...lists.at(-1)!.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(allowed.sort()).toEqual([...APP_KEYS].sort());
    for (const key of Object.values(APP_NAV)) expect(APP_KEYS).toContain(key);
  });

  it("leaves out settings of apps that aren't installed, and keeps them when they are", () => {
    const site = parseStoreSite({
      ...starterSite("Avelune", "catalog", ""),
      countdown: { label: "Sale ends in", endsAt: new Date(Date.now() + 86_400_000).toISOString() },
      giftCards: { enabled: true, amounts: [2500], currency: "usd" },
      bagOffer: { productId: "p1", headline: "Pairs well" },
      navigation: [{ label: "Home", target: "home" }, { label: "Gift cards", target: "gift-card" }],
    });
    const bare = withApps(site, []);
    expect(bare.countdown).toBeUndefined();
    expect(bare.giftCards).toBeUndefined();
    expect(bare.bagOffer).toBeUndefined();
    expect(bare.navigation.map((n) => n.target)).toEqual(["home"]);
    // The saved site itself is untouched, so reinstalling brings the settings back.
    expect(site.giftCards?.enabled).toBe(true);
    const full = withApps(site, APP_KEYS);
    expect(full).toMatchObject({ countdown: site.countdown, giftCards: site.giftCards, bagOffer: site.bagOffer });
    expect(full.navigation).toHaveLength(2);
  });

  it("is in the feature log", () => {
    expect(FEATURE_LOG.some((entry) => entry.name === "Apps" && entry.href === "/admin/apps")).toBe(true);
  });
});

describe("installing and removing apps", () => {
  it("installs once, removes cleanly, and rejects unknown apps", async () => {
    expect(await installedApps(STORE_ID)).toEqual([]);
    expect((await apps({ action: "install", app: "gift_cards" })).status).toBe(200);
    expect((await apps({ action: "install", app: "gift_cards" })).status).toBe(200);
    expect(state.workspace_apps).toHaveLength(1);
    expect(await installedApps(STORE_ID)).toEqual(["gift_cards"]);
    expect((await apps({ action: "install", app: "crypto_wallet" })).status).toBe(400);
    expect((await apps({ action: "install", app: "__proto__" })).status).toBe(400);
    expect((await apps({ action: "remove", app: "gift_cards" })).status).toBe(200);
    expect(await installedApps(STORE_ID)).toEqual([]);
  });

  it("requires a signed-in owner", async () => {
    jar.clear();
    expect((await apps({ action: "install", app: "affiliates" })).status).toBe(401);
    expect(state.workspace_apps).toHaveLength(0);
  });

  it("keeps an app's owner actions closed until it's installed", async () => {
    const blocked = await giftCards({ action: "issue", amount: 25, currency: "usd" });
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).error).toContain("Install the Gift cards app");
    expect((await affiliates({ action: "create", name: "Maya Lopez", commissionPercent: 15 })).status).toBe(409);
    expect(state.affiliates).toHaveLength(0);
    await apps({ action: "install", app: "affiliates" });
    expect((await affiliates({ action: "create", name: "Maya Lopez", commissionPercent: 15 })).status).toBe(200);
  });
});

describe("removing Affiliates", () => {
  it("keeps creator links landing on the store but stops crediting visits and sales", async () => {
    await apps({ action: "install", app: "affiliates" });
    await affiliates({ action: "create", name: "Maya Lopez", commissionPercent: 15, destination: "home" });
    expect(await findActiveAffiliate("maya-lopez")).not.toBeNull();
    await apps({ action: "remove", app: "affiliates" });
    expect(state.affiliates).toHaveLength(1);
    expect(await findActiveAffiliate("maya-lopez")).toBeNull();

    const redirect = await viaRedirect(new Request(`${ORIGIN}/via/maya-lopez`), { params: Promise.resolve({ code: "maya-lopez" }) });
    expect(redirect.status).toBe(307);
    expect(new URL(redirect.headers.get("location")!).searchParams.get("via")).toBeNull();

    const checkoutId = randomUUID();
    state.checkouts.push({ id: checkoutId, store_id: STORE_ID } as Checkout);
    await tagCheckoutAffiliate(checkoutId, "pod_via=maya-lopez");
    expect(state.checkouts[0].affiliate_code ?? null).toBeNull();
  });
});
