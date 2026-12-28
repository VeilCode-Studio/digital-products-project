import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { connectedAccounts } from "../lib/connected-accounts";

const OTHER = "7b1e2c34-5d6f-4a8b-9c0d-112233445566";

beforeEach(() => {
  resetFakes();
  vi.stubEnv("PINTEREST_APP_ID", "app");
  vi.stubEnv("PINTEREST_APP_SECRET", "secret");
  vi.stubEnv("PRINTFUL_CLIENT_ID", "");
  vi.stubEnv("CJ_API_KEY", "cj");
  vi.stubEnv("META_ACCESS_TOKEN", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("the accounts a workspace works with", () => {
  it("shows a connected Pinterest account and leaves out apps PodStore hasn't switched on", async () => {
    state.workspace_apps.push({ store_id: OTHER, app_key: "pinterest" });
    state.pinterest_connections.push({ store_id: OTHER, username: "hearthoak", account_type: "BUSINESS", status: "connected", last_error: null, connected_at: "2026-12-01T10:00:00Z", access_token: "never-shown" });
    const accounts = await connectedAccounts(OTHER);
    expect(accounts.map((a) => a.key)).toEqual(["stripe", "pinterest", "cj"]);
    const pinterest = accounts.find((a) => a.key === "pinterest")!;
    expect(pinterest).toMatchObject({ state: "connected", action: { href: "/admin/pinterest" } });
    expect(pinterest.detail).toContain("@hearthoak");
    expect(JSON.stringify(accounts)).not.toContain("never-shown");
    expect(accounts[0].state).toBe("not_connected");
  });

  it("asks to install the app before connecting, and to connect again when Pinterest stopped", async () => {
    expect((await connectedAccounts(OTHER)).find((a) => a.key === "pinterest")?.state).toBe("not_installed");
    state.workspace_apps.push({ store_id: OTHER, app_key: "pinterest" });
    state.pinterest_connections.push({ store_id: OTHER, username: "x", account_type: "PERSONAL", status: "reconnect", last_error: "Token revoked", connected_at: "2026-12-01T10:00:00Z" });
    expect((await connectedAccounts(OTHER)).find((a) => a.key === "pinterest")).toMatchObject({ state: "attention", detail: "Token revoked", action: { href: "/api/admin/pinterest/connect" } });
  });

  it("lists PodStore's own CJ and Meta access only on the platform workspace", async () => {
    const platform = await connectedAccounts(STORE_ID);
    expect(platform.find((a) => a.key === "cj")?.state).toBe("built_in");
    expect(platform.find((a) => a.key === "meta")?.state).toBe("not_connected");
    expect((await connectedAccounts(OTHER)).find((a) => a.key === "cj")?.state).toBe("not_connected");
    expect((await connectedAccounts(OTHER)).some((a) => a.key === "meta")).toBe(false);
  });
});
