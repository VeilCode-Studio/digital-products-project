import { beforeEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { POST } from "../app/api/admin/payments/stripe/[action]/route";
import { accountsV2Create, OWNER_ID, resetFakes, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";

vi.mock("@/lib/workspace", () => ({ requireWorkspace: async () => ({ ownerId: OWNER_ID, storeId: STORE_ID }) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn() }) }));

beforeEach(() => {
  resetFakes();
  vi.stubEnv("STRIPE_CONNECT_ENABLED", "true");
});

function start(country?: string) {
  const origin = "https://delivery.example.com";
  return POST(new Request(`${origin}/api/admin/payments/stripe/start`, {
    method: "POST",
    headers: { origin, "Content-Type": "application/json" },
    body: JSON.stringify({ country }),
  }), { params: Promise.resolve({ action: "start" }) });
}

it("opens Stripe account selection from the shared start endpoint without allocating a new account", async () => {
  const response = await start();
  expect(response.status).toBe(200);
  expect(new URL((await response.json()).url).hostname).toBe("connect.stripe.com");
  expect(state.payment_oauth_attempts[0]).toMatchObject({ flow: "oauth", store_id: STORE_ID });
  expect(accountsV2Create).not.toHaveBeenCalled();
});

it("uses new-account onboarding when account selection is unavailable", async () => {
  vi.stubEnv("STRIPE_CONNECT_CLIENT_ID", "");
  const response = await start("GB");
  expect(response.status).toBe(200);
  expect(accountsV2Create).toHaveBeenCalledOnce();
  expect(state.payment_oauth_attempts[0]).toMatchObject({ flow: "accounts_v2", store_id: STORE_ID });
});

it("sends a restricted account that was linked through OAuth to its Stripe Dashboard", async () => {
  state.payment_connections.push({
    id: randomUUID(), store_id: STORE_ID, provider: "stripe", external_account_id: "acct_seller",
    integration: "oauth_link", livemode: false, is_current: true, status: "restricted",
    charges_enabled: false, payouts_enabled: false, country: "GB", requirements: [],
    created_at: "", updated_at: "",
  });
  const response = await start();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ url: "https://dashboard.stripe.com/test/dashboard" });
  expect(state.payment_oauth_attempts).toHaveLength(0);
  expect(accountsV2Create).not.toHaveBeenCalled();
});
