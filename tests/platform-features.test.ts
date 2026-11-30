import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import { NextRequest } from "next/server";
import {
  resetFakes,
  state,
  OWNER_ID,
  getUser,
  seedProduct,
  seedStorefront,
  sessionsCreate,
  upload,
  signedUpload,
  sendEmail,
  supabase,
} from "./fakes";
import {
  platformFeatures,
  featureEnabled,
  clearFeatureCache,
  requireFeature,
} from "../lib/platform-features";
import {
  featureForPath,
  featureForTool,
} from "../lib/platform-feature-definitions";
import { updatePlatformFeature } from "../lib/platform-admin";
import { POST, GET } from "../app/api/platform/features/route";
import {
  createStorefront,
  loadSiteEditor,
  publishedSite,
} from "../lib/storefronts";
import { starterSite } from "../lib/store-site";
import { startCartCheckout } from "../lib/cart-checkout";
import { fulfillCart } from "../lib/cart-fulfillment";
import {
  getPublishedProductById,
  resolveDeliveryProduct,
} from "../lib/catalog";
import { prepareProductUpload } from "../lib/product-uploads";
import { saveSiteImage } from "../lib/site-media";
import { searchDomain } from "../lib/domain-provider";
import { startDomainPurchase } from "../lib/domain-purchase-checkout";
import {
  createPersonalToken,
  verifyBearer,
  revokeConnection,
} from "../lib/mcp/oauth";
import { listResearch } from "../lib/research";
import { STORE_ID } from "../lib/store-config";
import { proxy } from "../proxy";
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "owner-token" }) }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const origin = "https://delivery.example.com";
const pause = (key: string) => {
  state.platform_features.find(
    (r) => r.environment === "production" && r.key === key,
  )!.enabled = false;
  clearFeatureCache();
};
const body = (extra: Record<string, unknown> = {}) => ({
  environment: "production",
  key: "storefronts",
  enabled: false,
  revision: 0,
  reason: "Automated test",
  confirm: "DISABLE",
  ...extra,
});
const post = (value: object, from = origin) =>
  POST(
    new Request(origin + "/api/platform/features", {
      method: "POST",
      headers: { origin: from, "Content-Type": "application/json" },
      body: JSON.stringify(value),
    }),
  );
beforeEach(() => {
  resetFakes();
  clearFeatureCache();
});
afterEach(() => vi.useRealTimers());
it("allows only the configured platform owner, never editable merchant metadata", async () => {
  expect((await GET()).status).toBe(200);
  getUser.mockResolvedValue({ data: { user: null }, error: null });
  expect((await post(body())).status).toBe(401);
  vi.stubEnv("WORKSPACE_ONBOARDING_ENABLED", "true");
  vi.stubEnv("WORKSPACE_ONBOARDING_PRODUCTION_ENABLED", "true");
  getUser.mockResolvedValue({
    data: {
      user: {
        id: randomUUID(),
        email: "merchant@example.com",
        email_confirmed_at: new Date().toISOString(),
        user_metadata: { role: "admin", is_platform_admin: true },
      },
    },
    error: null,
  });
  expect((await GET()).status).toBe(403);
  expect((await post(body())).status).toBe(403);
  expect(state.platform_feature_audit).toHaveLength(0);
});
it("requires same origin, a reason, explicit disable confirmation and current environment", async () => {
  expect((await post(body(), "https://untrusted.example")).status).toBe(403);
  for (const changes of [{ confirm: "" }, { reason: "" }, { key: "unknown" }])
    expect((await post(body(changes))).status).toBe(400);
  expect((await post(body({ environment: "preview" }))).status).toBe(409);
  expect(state.platform_features.every((r) => r.enabled)).toBe(true);
});
it("writes an atomic audit entry, rejects stale changes and keeps staging separate", async () => {
  const result = await post(body());
  expect(result.status).toBe(200);
  expect(await featureEnabled("storefronts")).toBe(false);
  expect(state.platform_feature_audit).toMatchObject([
    {
      actor_id: OWNER_ID,
      reason: "Automated test",
      previous_enabled: true,
      enabled: false,
      revision: 1,
      environment: "production",
    },
  ]);
  expect(
    state.platform_features.find(
      (r) => r.environment === "preview" && r.key === "storefronts",
    )?.enabled,
  ).toBe(true);
  expect((await post(body({ enabled: true, revision: 0 }))).status).toBe(409);
  await updatePlatformFeature(body({ enabled: true, revision: 1 }));
  expect(await featureEnabled("storefronts")).toBe(true);
  expect(state.platform_feature_audit).toHaveLength(2);
});
it("bounds cached reads to five seconds and fails closed when configuration cannot be loaded", async () => {
  vi.useFakeTimers();
  expect(await featureEnabled("storefronts")).toBe(true);
  state.platform_features.find(
    (r) => r.environment === "production" && r.key === "storefronts",
  )!.enabled = false;
  expect(await featureEnabled("storefronts")).toBe(true);
  vi.advanceTimersByTime(5001);
  expect(await featureEnabled("storefronts")).toBe(false);
  state.dbError = true;
  clearFeatureCache();
  await expect(requireFeature("storefronts")).rejects.toMatchObject({
    status: 503,
  });
  state.dbError = false;
  state.platform_features = [];
  await expect(platformFeatures()).rejects.toMatchObject({ status: 503 });
});
it("rejects branded routes and assistant access before their database work, with paid receipt exceptions", async () => {
  pause("storefronts");
  const spy = vi.spyOn(supabase, "from");
  for (const path of [
    "/admin/site",
    "/admin/site/" + randomUUID(),
    "/api/admin/site",
    "/api/admin/site/media",
    "/api/site-media",
    "/sites/" + randomUUID() + "/shop",
    "/preview/storefront/" + "a".repeat(43),
    "/shops/" + STORE_ID + "/collections/mugs",
    "/api/cart/checkout",
  ]) {
    const r = await proxy(new NextRequest(origin + path));
    expect(r.status).toBe(503);
    expect(r.headers.get("Cache-Control")).toContain("no-store");
  }
  expect(
    spy.mock.calls.filter((c) => c[0] !== "platform_features"),
  ).toHaveLength(0);
  spy.mockRestore();
  expect(featureForPath("/sites/" + STORE_ID + "/order")).toBeNull();
  for (const path of [
    "/api/cart/download",
    "/api/download",
    "/api/cart/status",
    "/api/stripe-webhook",
    "/api/stripe-connect-webhook",
    "/api/cron/daily",
    "/api/platform/features",
  ])
    expect(featureForPath(path)).toBeNull();
  pause("assistants");
  expect((await proxy(new NextRequest(origin + "/api/mcp"))).status).toBe(503);
});
it("stops studio services, images and new catalog carts while retaining standalone products", async () => {
  const p = seedProduct(),
    standalone = seedProduct({ slug: "standalone" }),
    f = seedStorefront({
      ...starterSite("Brand", "catalog"),
      productIds: [p.id],
    });
  pause("storefronts");
  await expect(
    createStorefront(STORE_ID, OWNER_ID, {
      name: "New brand",
      mode: "catalog",
    }),
  ).rejects.toMatchObject({ status: 503 });
  await expect(loadSiteEditor(STORE_ID, f.id)).rejects.toMatchObject({
    status: 503,
  });
  expect(await publishedSite(STORE_ID, f.id)).toBeNull();
  expect(await getPublishedProductById(p.id)).toBeNull();
  expect((await getPublishedProductById(standalone.id))?.id).toBe(
    standalone.id,
  );
  await expect(
    saveSiteImage(STORE_ID, new Uint8Array([1])),
  ).rejects.toMatchObject({ status: 503 });
  expect(upload).not.toHaveBeenCalled();
  await expect(
    prepareProductUpload({
      productId: p.id,
      revision: p.revision,
      kind: "cover",
      filename: "cover.png",
      size: 100,
    }),
  ).rejects.toMatchObject({ status: 503 });
  expect(signedUpload).not.toHaveBeenCalled();
  await expect(
    startCartCheckout(
      STORE_ID,
      randomUUID(),
      [{ productId: p.id, variantId: null, quantity: 1 }],
      f.id,
    ),
  ).rejects.toMatchObject({ status: 503 });
  expect(sessionsCreate).not.toHaveBeenCalled();
});
it("keeps already-paid cart fulfilment and download snapshots working while storefronts are paused", async () => {
  const p = seedProduct();
  const f = seedStorefront({
    ...starterSite("Brand", "catalog"),
    productIds: [p.id],
  });
  await startCartCheckout(
    STORE_ID,
    randomUUID(),
    [{ productId: p.id, variantId: null, quantity: 1 }],
    f.id,
  );
  const c = state.checkouts[0],
    saved = state.sessions.get(c.stripe_session_id!)!;
  const paid = {
    ...saved,
    id: c.stripe_session_id,
    mode: "payment",
    payment_status: "paid",
    client_reference_id: c.id,
    currency: c.currency,
    amount_subtotal: c.amount,
    amount_total: c.amount,
    total_details: { amount_discount: 0, amount_shipping: 0 },
    customer_details: { email: "buyer@example.com", name: "Buyer" },
  } as unknown as Stripe.Checkout.Session;
  state.sessions.set(paid.id, paid as unknown as Record<string, unknown>);
  pause("storefronts");
  await fulfillCart(paid, null);
  expect(state.orders).toHaveLength(1);
  expect(sendEmail).toHaveBeenCalledOnce();
  expect(state.cart_downloads).toHaveLength(1);
  const snapshot = {
    name: "Paid file",
    shortName: "File",
    emailSubject: "Your file",
    storagePath: `${STORE_ID}/${p.id}/downloads/paid.pdf`,
    downloadFilename: "paid.pdf",
    templatesUrl: null,
  };
  expect(await resolveDeliveryProduct(p.id, snapshot)).toEqual(snapshot);
});
it("pauses existing assistant tokens and new grants but allows revocation", async () => {
  const token = await createPersonalToken("Agent", ["read", "build"]);
  pause("assistants");
  await expect(verifyBearer("Bearer " + token.token)).rejects.toMatchObject({
    status: 503,
  });
  await expect(createPersonalToken("Another", ["read"])).rejects.toMatchObject({
    status: 503,
  });
  await revokeConnection(token.connection.id);
  expect(state.mcp_connections[0].revoked_at).toBeTruthy();
});
it("blocks research and domain shopping before supplier, registrar or Stripe calls", async () => {
  pause("research");
  await expect(listResearch()).rejects.toMatchObject({ status: 503 });
  pause("domain_shopping");
  const network = vi.fn();
  vi.stubGlobal("fetch", network);
  await expect(searchDomain("example.com")).rejects.toMatchObject({
    status: 503,
  });
  await expect(startDomainPurchase({}, {} as never)).rejects.toMatchObject({
    status: 503,
  });
  expect(network).not.toHaveBeenCalled();
  expect(sessionsCreate).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  expect(featureForTool("preview_storefront")).toBe("storefronts");
  expect(featureForTool("search_cj_products")).toBe("research");
  expect(featureForTool("list_orders")).toBeNull();
});
