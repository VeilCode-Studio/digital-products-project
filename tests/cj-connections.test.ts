import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resetFakes, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { cjConnection, connectCj, cjOrdering, cjWorkspaces, disconnectCj, withCjLookups, withCjOrders } from "../lib/cj-connections";
import { cjBalance, searchCj } from "../lib/cj";
import { planCjOrder, placeCjOrder } from "../lib/cj-orders";

const A = "5e46ab45-1909-4087-81f2-1004d7c46689", B = "6e46ab45-1909-4087-81f2-1004d7c46689";
const KEY = "CJ12345@api@abcdefabcdef9876", ok = (data: unknown) => Response.json({ code: 200, result: true, data });
let calls: { path: string; token: string | null; body: string }[], refuse: string | null, tokens: Record<string, string>;
beforeEach(() => {
  resetFakes(); vi.stubEnv("CJ_API_KEY", "platform-key"); vi.spyOn(console, "error").mockImplementation(() => {});
  state.stores.push({ ...state.stores[0], id: A, owner_user_id: randomUUID() }, { ...state.stores[0], id: B, owner_user_id: randomUUID() });
  calls = []; refuse = null; tokens = { [KEY]: "token-a", "platform-key": "token-platform" };
  vi.stubGlobal("fetch", vi.fn(async (url: string | URL, init: RequestInit = {}) => {
    const path = String(url).split("/v1")[1], token = new Headers(init.headers).get("CJ-Access-Token"), body = String(init.body ?? "");
    calls.push({ path, token, body });
    if (path.includes("getAccessToken")) {
      const issued = tokens[JSON.parse(body).apiKey];
      return issued ? ok({ accessToken: issued, accessTokenExpiryDate: new Date(Date.now() + 100 * 86400_000).toISOString() }) : Response.json({ code: 1600005, result: false, message: "APIkey is wrong" }, { status: 401 });
    }
    if (refuse && token === refuse) return Response.json({ code: 1600001, result: false, message: "Invalid API key" }, { status: 401 });
    if (path.includes("getBalance")) return ok({ amount: token === "token-a" ? 12.5 : 99 });
    return ok({ content: [] });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const lastToken = () => calls.filter((call) => !call.path.includes("getAccessToken")).at(-1)?.token;

it("checks a key, keeps it encrypted, and shows only its last characters", async () => {
  await expect(connectCj(A, "user", "wrong-key-that-is-long")).rejects.toMatchObject({ status: 400 });
  expect(state.cj_connections).toEqual([]);
  const connection = await connectCj(A, "user", ` ${KEY} `);
  expect(connection).toMatchObject({ status: "connected", keyHint: "9876" });
  expect(JSON.stringify(state.cj_connections)).not.toContain(KEY);
  expect(JSON.stringify(state.cj_connections)).not.toContain("token-a");
  expect(JSON.stringify(await cjConnection(A))).not.toMatch(/api@|v1\./);
});
it("uses the merchant's account for their own work only", async () => {
  await connectCj(A, "user", KEY);
  await withCjLookups(A, () => searchCj("lamp")); expect(lastToken()).toBe("token-a");
  await withCjLookups(B, () => searchCj("lamp")); expect(lastToken()).toBe("token-platform");
  await withCjLookups(STORE_ID, () => searchCj("lamp")); expect(lastToken()).toBe("token-platform");
  expect(await withCjOrders(A, cjBalance)).toBe(1250);
  // Two merchants at the same moment never share an account.
  await Promise.all([withCjLookups(A, async () => { await searchCj("a"); }), withCjLookups(B, async () => { await searchCj("b"); })]);
  expect(calls.find((call) => call.path.includes("keyWord=a&"))!.token).toBe("token-a");
  expect(calls.find((call) => call.path.includes("keyWord=b&"))!.token).toBe("token-platform");
});
it("never orders with PodStore's account for a merchant", async () => {
  expect([await cjOrdering(A), await cjOrdering(STORE_ID)]).toEqual(["connect", "ready"]);
  for (const attempt of [() => planCjOrder(randomUUID(), A), () => placeCjOrder(randomUUID(), "CJPacket", A), () => withCjOrders(A, cjBalance)]) await expect(attempt()).rejects.toMatchObject({ status: 409 });
  expect(calls).toEqual([]);
});
it("asks the merchant to reconnect when CJ refuses their key, without blaming the platform", async () => {
  await connectCj(A, "user", KEY); refuse = "token-a";
  // Lookups carry on with PodStore's key; orders stop.
  await expect(withCjLookups(A, () => searchCj("lamp"))).resolves.toEqual([]);
  expect(lastToken()).toBe("token-platform");
  expect(await cjConnection(A)).toMatchObject({ status: "reconnect" });
  await expect(withCjOrders(A, cjBalance)).rejects.toThrow(/again/);
  expect(await cjWorkspaces()).toEqual([]);
  expect((state as unknown as Record<string, unknown[]>).integration_alerts ?? []).toEqual([]);
});
it("disconnects one merchant and leaves the other", async () => {
  tokens["CJ999@api@otherotherother1"] = "token-b";
  await connectCj(A, "user", KEY); await connectCj(B, "user", "CJ999@api@otherotherother1");
  await disconnectCj(A);
  expect(await cjConnection(A)).toBeNull();
  expect(await cjConnection(B)).toMatchObject({ status: "connected" });
});
