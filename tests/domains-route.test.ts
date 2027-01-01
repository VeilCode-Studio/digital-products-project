import { beforeEach, expect, it, vi } from "vitest";
import { POST, GET } from "../app/api/admin/domains/route";
import { resetFakes } from "./fakes";
import { stubDevelopment } from "./env";

const session = vi.hoisted(() => ({ token: "owner-token" as string | null }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => session.token ? { value: session.token } : undefined }) }));
beforeEach(() => { resetFakes(); session.token = "owner-token"; vi.stubGlobal("fetch", vi.fn()); });
const request = (action: string, origin = "https://delivery.example.com") => new Request(`${origin}/api/admin/domains`, {
  method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify({ action, hostname: "mybrand.com", expectedPrice: 15.99 }),
});
it("requires owner authentication for domain actions", async () => {
  session.token = null;
  expect((await POST(request("search"))).status).toBe(401);
  expect((await GET()).status).toBe(401);
  expect(fetch).not.toHaveBeenCalled();
});
it("returns a private, read-only service check to the authenticated owner", async () => {
  vi.stubEnv("CUSTOM_DOMAINS_ENABLED", "true");
  vi.stubEnv("DOMAIN_VERCEL_TOKEN", "provider-test-token");
  vi.stubEnv("DOMAIN_VERCEL_PROJECT_ID", "project-test");
  vi.stubEnv("DOMAIN_VERCEL_TEAM_ID", "team-test");
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ id: "project-test" }));
  const response = await GET();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toMatchObject({ ready: true });
});
it("requires the platform Origin for domain management", async () => {
  expect((await POST(request("connect", "https://evil.com"))).status).toBe(403);
  expect(fetch).not.toHaveBeenCalled();
});
it("rejects domain search and rehearsal when the feature is disabled", async () => {
  vi.stubEnv("DOMAIN_PURCHASE_PREVIEW", "false");
  expect((await POST(request("search"))).status).toBe(404);
  expect((await POST(request("rehearse"))).status).toBe(404);
  expect(fetch).not.toHaveBeenCalled();
});
it("supports the reviewed discovery flow in production without a registration action", async () => {
  vi.stubEnv("DOMAIN_PURCHASE_PREVIEW", "true");
  const quote = { domain: "mybrand.com", available: true, years: 1, price: 12, renewalPrice: 15, premium: false };
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ results: [quote] }));
  const search = await POST(request("search"));
  expect(search.status).toBe(200);
  expect(await search.json()).toEqual({ ok: true, quotes: [{ ...quote, price: 15.99, renewalPrice: 18.99 }] });
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ results: [quote] }));
  const rehearsal = await POST(request("rehearse"));
  expect(await rehearsal.json()).toMatchObject({ simulated: true, registered: false, charged: false });
  expect((await POST(request("purchase"))).status).toBe(400);
  expect(vi.mocked(fetch).mock.calls.every(([url]) => url === "https://api.vercel.com/v1/registrar/domains/search")).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(2);
});
it("completes a staging rehearsal without purchase or payment calls", async () => {
  stubDevelopment({ DOMAIN_PURCHASE_PREVIEW: "true" });
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ results: [{ domain: "mybrand.com", available: true, years: 1, price: 12, renewalPrice: 15, premium: false }] }));
  const response = await POST(request("rehearse", "http://localhost:3000"));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ simulated: true, registered: false, charged: false });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(vi.mocked(fetch).mock.calls[0][0]).toBe("https://api.vercel.com/v1/registrar/domains/search");
});
