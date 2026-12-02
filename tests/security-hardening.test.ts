import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, state } from "./fakes";

import { POST as registerRoute } from "../app/api/oauth/register/route";
import { POST as cspReport } from "../app/api/csp-report/route";
import { clientAddress, enforceRateLimit, LIMITS, limitKey } from "../lib/rate-limit";
import nextConfig from "../next.config";
import { siteDomainPath } from "../lib/site-domain-rules";

const ORIGIN = "https://delivery.example.com";
const register = (ip: string) => registerRoute(new Request(`${ORIGIN}/api/oauth/register`, {
  method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": `${ip}, 10.0.0.1` },
  body: JSON.stringify({ client_name: "Probe", redirect_uris: ["https://client.example/callback"], token_endpoint_auth_method: "none" }),
}));

beforeEach(() => {
  resetFakes();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("rate limits", () => {
  it("identifies callers by their first forwarded address and never stores it in the clear", () => {
    const req = new Request(ORIGIN, { headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1" } });
    expect(clientAddress(req)).toBe("203.0.113.7");
    const key = limitKey("checkout", "203.0.113.7");
    expect(key).toMatch(/^checkout:[0-9a-f]{64}$/);
    expect(key).not.toContain("203.0.113.7");
    expect(limitKey("oauth-register", "203.0.113.7")).not.toBe(key.replace("checkout", "oauth-register"));
  });

  it("stops OAuth registration floods from one address without affecting others", async () => {
    for (let i = 0; i < LIMITS["oauth-register"].limit; i++) expect((await register("198.51.100.4")).status).toBe(201);
    const blocked = await register("198.51.100.4");
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).error_description).toContain("Too many attempts");
    expect((await register("198.51.100.5")).status).toBe(201);
    expect(state.mcp_clients).toHaveLength(LIMITS["oauth-register"].limit + 1);
  });

  it("limits checkout attempts per address, and lets requests through if counts can't be read", async () => {
    const req = new Request(ORIGIN, { headers: { "x-real-ip": "192.0.2.9" } });
    for (let i = 0; i < LIMITS.checkout.limit; i++) await enforceRateLimit(req, "checkout");
    await expect(enforceRateLimit(req, "checkout")).rejects.toMatchObject({ status: 429 });
    state.dbError = true;
    await expect(enforceRateLimit(new Request(ORIGIN, { headers: { "x-real-ip": "192.0.2.10" } }), "checkout")).resolves.toBeUndefined();
  });

  it("is applied before every public checkout and OAuth registration does any work", () => {
    for (const file of ["app/api/checkout/route.ts", "app/api/checkout/physical/route.ts", "app/api/cart/checkout/route.ts", "app/api/gift-cards/checkout/route.ts"]) {
      const source = readFileSync(file, "utf8");
      expect(source.indexOf('enforceRateLimit(req, "checkout")'), file).toBeGreaterThan(0);
      expect(source.indexOf('enforceRateLimit(req, "checkout")'), file).toBeLessThan(source.indexOf("jsonObject(req"));
    }
    const register = readFileSync("app/api/oauth/register/route.ts", "utf8");
    expect(register.indexOf('enforceRateLimit(req, "oauth-register")')).toBeLessThan(register.indexOf("req.text()"));
  });
});

describe("security headers", () => {
  it("sends nosniff, same-site framing only, a referrer policy, a permissions policy and a report-only CSP on every page", async () => {
    const rules = await nextConfig.headers!();
    const all = rules.find((rule) => rule.source === "/:path*")!;
    const headers = Object.fromEntries(all.headers.map((h) => [h.key, h.value]));
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["X-Frame-Options"]).toBe("SAMEORIGIN");
    expect(headers["Content-Security-Policy"]).toBe("frame-ancestors 'self'");
    expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["Permissions-Policy"]).toContain("camera=()");
    const csp = headers["Content-Security-Policy-Report-Only"];
    for (const part of ["default-src 'self'", "https://js.stripe.com", "object-src 'none'", "base-uri 'self'", "report-uri /api/csp-report"]) expect(csp).toContain(part);
  });

  it("logs only the directive and origin from CSP reports, and accepts them on store domains", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const response = await cspReport(new Request(`${ORIGIN}/api/csp-report`, { method: "POST", headers: { "Content-Type": "application/csp-report" },
      body: JSON.stringify({ "csp-report": { "effective-directive": "script-src-elem", "blocked-uri": "https://evil.example/x.js?token=secret" } }) }));
    expect(response.status).toBe(204);
    expect(warn).toHaveBeenCalledWith("CSP report", "script-src-elem", "https://evil.example");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret");
    expect((await cspReport(new Request(`${ORIGIN}/api/csp-report`, { method: "POST", body: "not json" }))).status).toBe(204);
    expect(siteDomainPath("/api/csp-report", "00000000-0000-4000-8000-000000000000")).toBe("/api/csp-report");
  });
});
