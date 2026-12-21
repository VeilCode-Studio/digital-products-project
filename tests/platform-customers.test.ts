import { beforeEach, describe, expect, it, vi } from "vitest";

const OWNER = "975ac870-5ab8-43a5-9d70-c051c42fc61f";
const CUSTOMER = "11111111-1111-4111-8111-111111111111";
const STORE = "22222222-2222-4222-8222-222222222222";
const world = vi.hoisted(() => ({ calls: [] as string[], rpcError: false, password: "right-password" }));

vi.mock("../lib/platform-admin", () => ({ requirePlatformAdmin: async () => ({ id: "975ac870-5ab8-43a5-9d70-c051c42fc61f", email: "owner@example.com" }) }));
vi.mock("../lib/auth", () => ({
  getOwnerId: () => "975ac870-5ab8-43a5-9d70-c051c42fc61f",
  authClient: () => ({ auth: { signInWithPassword: async ({ password }: { password: string }) =>
    password === world.password ? { data: { user: { id: "975ac870-5ab8-43a5-9d70-c051c42fc61f" } }, error: null } : { data: {}, error: {} } } }),
}));
vi.mock("../lib/billing-access", () => ({ billingMode: () => false, workspaceBilling: async () => null }));
vi.mock("../lib/domain-provider", () => ({ removeDomain: async () => {} }));
vi.mock("../lib/env", () => ({ getEnv: () => ({ SUPABASE_BUCKET: "products", APP_URL: "http://localhost:3000" }) }));
vi.mock("../lib/stripe", () => ({ getStripe: () => ({}) }));
vi.mock("../lib/supabase", () => ({
  getSupabase: () => {
    const query = (table: string) => {
      const result = () => ({ data: table === "stores" ? [{ id: STORE, owner_user_id: CUSTOMER, name: "Their shop" }] : [], error: null });
      const chain: Record<string, unknown> = {
        select: () => chain, eq: () => chain,
        insert: async (row: { action: string }) => { world.calls.push(`record:${row.action}`); return { error: null }; },
        update: (values: { suspended_at: string | null }) => { world.calls.push(values.suspended_at ? "mark" : "unmark"); return chain; },
        then: (done: (value: unknown) => unknown) => Promise.resolve(result()).then(done),
      };
      return chain;
    };
    return {
      from: query,
      rpc: async (name: string, args: Record<string, unknown>) => {
        if (name === "delete_workspace") {
          world.calls.push(`delete_workspace:${args.p_protected_user === OWNER}`);
          return { error: world.rpcError ? { message: "no" } : null };
        }
        return { data: true, error: null };
      },
      storage: { from: (bucket: string) => ({
        list: async (folder: string) => ({ data: folder === STORE ? [{ name: "file.png", id: "f" }] : [], error: null }),
        remove: async (paths: string[]) => { world.calls.push(`remove:${bucket}:${paths.length}`); return { error: null }; },
      }) },
      auth: { admin: {
        getUserById: async (id: string) => ({ data: { user: { id, email: "them@example.com" } }, error: null }),
        updateUserById: async (_: string, values: { ban_duration: string }) => { world.calls.push(`ban:${values.ban_duration !== "none"}`); return { error: null }; },
        deleteUser: async () => { world.calls.push("deleteUser"); return { error: null }; },
      } },
    };
  },
}));

import { deleteCustomer, setSuspended } from "../lib/platform-customers";
import { customerState } from "../lib/platform-customers-shared";

const good = { id: CUSTOMER, email: "them@example.com", password: "right-password", reason: "Asked us to" };
beforeEach(() => { world.calls = []; world.rpcError = false; });

describe("deleting a customer", () => {
  it.each([
    ["another email", { email: "someone@example.com" }, "does not match"],
    ["a wrong password", { password: "guess" }, "not right"],
    ["no reason", { reason: "" }, "Say why"],
    ["the platform owner", { id: OWNER }, "not found"],
  ])("touches nothing with %s", async (_, change, message) => {
    await expect(deleteCustomer({ ...good, ...change })).rejects.toThrow(message);
    expect(world.calls).toEqual([]);
  });
  it("blocks them first, removes records before files and the sign-in last", async () => {
    await expect(deleteCustomer(good)).resolves.toMatchObject({ ok: true, leftovers: [] });
    expect(world.calls).toEqual(["ban:true", "mark", "delete_workspace:true", "remove:storefront:1", "remove:products:1", "deleteUser", "record:deleted"]);
  });
  it("keeps files and the account when the records cannot be removed", async () => {
    world.rpcError = true;
    await expect(deleteCustomer(good)).rejects.toThrow("could not be deleted");
    expect(world.calls).not.toContain("deleteUser");
    expect(world.calls.some((call) => call.startsWith("remove:"))).toBe(false);
  });
});

it("suspends by closing the store and blocking sign-in, and restores both", async () => {
  await expect(setSuspended({ id: CUSTOMER }, true)).rejects.toThrow("Say why");
  await setSuspended({ id: CUSTOMER, reason: "Chargebacks" }, true);
  await setSuspended({ id: CUSTOMER }, false);
  expect(world.calls).toEqual(["mark", "ban:true", "record:suspended", "unmark", "ban:false", "record:restored"]);
});

it("names where each customer stands", () => {
  const base = { suspended: false, verified: true, hasStore: true, billing: null, trialEnd: new Date(Date.now() + 86_400_000).toISOString() };
  expect(customerState(base)).toBe("trial");
  expect(customerState({ ...base, trialEnd: new Date(0).toISOString() })).toBe("expired");
  expect(customerState({ ...base, verified: false })).toBe("unverified");
  expect(customerState({ ...base, hasStore: false })).toBe("no-store");
  expect(customerState({ ...base, suspended: true, verified: false })).toBe("suspended");
});
