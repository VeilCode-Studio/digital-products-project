import { randomUUID } from "node:crypto";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seedStorefront, resetFakes, rpc as databaseRpc, seedOrder, seedProduct, state, storageList, upload } from "./fakes";
import { approveAuthorization, createPersonalToken, exchangeToken, readAuthorizeRequest, redirectWith, registerClient, revokeConnection, verifyBearer, verifyPkce } from "../lib/mcp/oauth";
import { appendUpload, finishUpload, privateAddress, startUpload, downloadFile } from "../lib/mcp/files";
import type { McpScope } from "../lib/database.types";
import { STORE_ID } from "../lib/store-config";
import * as printful from "../lib/printful";
import { assistantMockupResult } from "../lib/mcp/printful";
import { processPrintfulMockup } from "../lib/mcp/printful-jobs";
import { HttpError } from "../lib/http";
import { storefrontMediaBase } from "../lib/storefront";
import { send } from "@vercel/queue";
import { seal } from "../lib/secret-box";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }) }));
// Every hostname resolves to a public address in Anthropic's published range; literal IPs are unaffected.
vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "160.79.104.10", family: 4 }] }));
vi.mock("@vercel/queue", () => ({ send: vi.fn().mockResolvedValue({ messageId: "mockup-message" }) }));

import { POST as mcpPost } from "../app/api/mcp/route";
import { POST as tokenPost } from "../app/api/oauth/token/route";
import { POST as registerPost } from "../app/api/oauth/register/route";
import { POST as authorizePost } from "../app/api/oauth/authorize/route";
import { GET as resourceMetadata } from "../app/.well-known/oauth-protected-resource/[[...path]]/route";
import { GET as serverMetadata } from "../app/.well-known/oauth-authorization-server/[[...path]]/route";

const ORIGIN = "https://delivery.example.com";
const VERIFIER = "a".repeat(20) + "-verifier-" + "b".repeat(20);
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

beforeEach(() => {
  resetFakes(); jar.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); });

async function connect(scopes: McpScope[] = ["read", "research", "build"]) {
  return (await createPersonalToken("Claude Code", scopes)).token;
}
let rpcId = 0;
async function rpc(token: string | null, method: string, params: Record<string, unknown> = {}) {
  const response = await mcpPost(new Request(`${ORIGIN}/api/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  }));
  return { status: response.status, headers: response.headers, body: await response.json() as { result?: Record<string, unknown> & { structuredContent?: Record<string, unknown>; isError?: boolean; content?: { text: string }[]; tools?: { name: string }[] }; error?: unknown } };
}
const call = async (token: string, name: string, args: Record<string, unknown> = {}) => (await rpc(token, "tools/call", { name, arguments: args })).body.result!;

describe("assistant sign-in (OAuth 2.1)", () => {
  it("registers an app, gets the owner's approval, and issues rotating tokens", async () => {
    const client = await registerClient({ client_name: "Claude", redirect_uris: [REDIRECT] });
    expect(client).toMatchObject({ client_name: "Claude", token_endpoint_auth_method: "none" });
    expect(client).not.toHaveProperty("client_secret");

    const request = await readAuthorizeRequest({ client_id: client.client_id, redirect_uri: REDIRECT, response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256", state: "xyz", scope: "read research" });
    expect(request.scopes).toEqual(["read", "research"]);
    const location = new URL(await approveAuthorization(request, ["read"]));
    expect(location.origin + location.pathname).toBe(REDIRECT);
    expect(location.searchParams.get("state")).toBe("xyz");
    const code = location.searchParams.get("code")!;

    const form = (values: Record<string, string>) => new URLSearchParams({ client_id: client.client_id, ...values });
    await expect(exchangeToken(form({ grant_type: "authorization_code", code, redirect_uri: REDIRECT, code_verifier: "wrong".repeat(10) }), null)).rejects.toThrow("PKCE");
    // The failed attempt used the code up: codes are single-use.
    await expect(exchangeToken(form({ grant_type: "authorization_code", code, redirect_uri: REDIRECT, code_verifier: VERIFIER }), null)).rejects.toThrow("invalid or expired");

    const second = new URL(await approveAuthorization(request, ["read"])).searchParams.get("code")!;
    const tokens = await exchangeToken(form({ grant_type: "authorization_code", code: second, redirect_uri: REDIRECT, code_verifier: VERIFIER }), null);
    expect(tokens).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: "read" });
    expect(state.mcp_connections).toHaveLength(1); // reconnecting reuses the app's connection
    expect(JSON.stringify(state.mcp_secrets)).not.toContain(tokens.access_token); // stored hashed only

    const caller = await verifyBearer(`Bearer ${tokens.access_token}`);
    expect(caller?.scopes).toEqual(["read"]);

    const refreshed = await exchangeToken(form({ grant_type: "refresh_token", refresh_token: tokens.refresh_token }), null);
    expect(refreshed.access_token).not.toBe(tokens.access_token);
    // Reusing a spent refresh token is treated as theft: every token for the connection stops working.
    await expect(exchangeToken(form({ grant_type: "refresh_token", refresh_token: tokens.refresh_token }), null)).rejects.toThrow("invalid or expired");
    expect(await verifyBearer(`Bearer ${refreshed.access_token}`)).toBeNull();
  });

  it("checks PKCE, redirects and confidential clients", async () => {
    expect(verifyPkce(VERIFIER, CHALLENGE)).toBe(true);
    expect(verifyPkce("short", CHALLENGE)).toBe(false);
    await expect(registerClient({ redirect_uris: ["http://evil.example/cb"] })).rejects.toThrow("redirect");
    await expect(registerClient({ redirect_uris: ["https://ok.example/cb#frag"] })).rejects.toThrow("redirect");
    expect(await registerClient({ redirect_uris: ["http://localhost:6274/callback"] })).toMatchObject({ client_name: "Assistant" });

    const client = await registerClient({ client_name: "ChatGPT", redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"], token_endpoint_auth_method: "client_secret_post" });
    expect(client.client_secret).toMatch(/^vccs_/);
    await expect(readAuthorizeRequest({ client_id: client.client_id, redirect_uri: "https://evil.example/cb", response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256" })).rejects.toThrow("return address");
    await expect(readAuthorizeRequest({ client_id: client.client_id, response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "plain" })).rejects.toThrow("PKCE");

    const request = await readAuthorizeRequest({ client_id: client.client_id, response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256" });
    const code = new URL(await approveAuthorization(request, ["read", "build"])).searchParams.get("code")!;
    const base = { grant_type: "authorization_code", code, code_verifier: VERIFIER, client_id: client.client_id };
    await expect(exchangeToken(new URLSearchParams({ ...base, client_secret: "wrong" }), null)).rejects.toThrow("authentication");
    const basic = `Basic ${Buffer.from(`${client.client_id}:${client.client_secret}`).toString("base64")}`;
    expect(await exchangeToken(new URLSearchParams({ grant_type: "authorization_code", code: new URL(await approveAuthorization(request, ["read"])).searchParams.get("code")!, code_verifier: VERIFIER }), basic)).toMatchObject({ scope: "read" });
  });

  it("signs Claude in with its published client details (CIMD), on any loopback port", async () => {
    const CLAUDE = "https://claude.ai/oauth/claude-code-client-metadata";
    const fetch = vi.fn(async () => Response.json({
      client_id: CLAUDE, client_name: "Claude Code", redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"],
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none",
    }));
    vi.stubGlobal("fetch", fetch);
    const params = { client_id: CLAUDE, redirect_uri: "http://localhost:3118/callback", response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256", state: "c1" };
    const request = await readAuthorizeRequest(params);
    expect(request.client).toMatchObject({ client_id: CLAUDE, name: "Claude Code" });
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toBe(CLAUDE);
    const code = new URL(await approveAuthorization(request, ["read"])).searchParams.get("code")!;
    const tokens = await exchangeToken(new URLSearchParams({ grant_type: "authorization_code", code, client_id: CLAUDE, redirect_uri: "http://localhost:3118/callback", code_verifier: VERIFIER }), null);
    expect(tokens).toMatchObject({ token_type: "Bearer", scope: "read" });
    expect(state.mcp_connections[0]).toMatchObject({ name: "Claude Code", client_id: CLAUDE });

    // The port can change; the path can't, and a non-loopback host never matches loosely.
    await expect(readAuthorizeRequest({ ...params, redirect_uri: "http://localhost:9999/elsewhere" })).rejects.toThrow("return address");
    await expect(readAuthorizeRequest({ ...params, redirect_uri: "http://evil.example:3118/callback" })).rejects.toThrow("return address");
    // A document that doesn't name itself is refused.
    fetch.mockImplementationOnce(async () => Response.json({ client_id: "https://other.example/doc", redirect_uris: ["http://localhost/callback"] }));
    await expect(readAuthorizeRequest(params)).rejects.toThrow("don't match");
  });

  it("hands a long signed state (Gemini) back unchanged, and refuses an absurd one", async () => {
    const google = await registerClient({ client_name: "Google", redirect_uris: ["https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-test"], token_endpoint_auth_method: "client_secret_post" });
    const longState = `AX${"q8_-Zr0+/=".repeat(260)}`;
    const params = { client_id: google.client_id, redirect_uri: "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-test", response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256", state: longState };
    const back = new URL(await approveAuthorization(await readAuthorizeRequest(params), ["read"]));
    expect(back.searchParams.get("state")).toBe(longState);
    await expect(readAuthorizeRequest({ ...params, state: "x".repeat(9000) })).rejects.toThrow("too long");
  });

  it("signs ChatGPT in with its published client details and a private-key-signed token request", async () => {
    const CHATGPT = "https://chatgpt.com/oauth/client.json";
    const JWKS = "https://chatgpt.com/oauth/jwks.json";
    const CALLBACK = "https://chatgpt.com/connector_platform_oauth_redirect";
    const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const fetch = vi.fn(async (input: string | URL | Request) => String(input) === JWKS
      ? Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "cimd-1", use: "sig", alg: "RS256" }] })
      : Response.json({ client_id: CHATGPT, client_name: "ChatGPT", redirect_uris: [CALLBACK], token_endpoint_auth_method: "private_key_jwt", token_endpoint_auth_signing_alg: "RS256", jwks_uri: JWKS }));
    vi.stubGlobal("fetch", fetch);
    const assertion = (claims: Record<string, unknown>, key = privateKey) => {
      const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
      const signed = `${encode({ alg: "RS256", kid: "cimd-1", typ: "JWT" })}.${encode({ iss: CHATGPT, sub: CHATGPT, aud: `${ORIGIN}/api/oauth/token`, exp: Math.floor(Date.now() / 1000) + 300, jti: "j1", ...claims })}`;
      return `${signed}.${sign("sha256", Buffer.from(signed), key).toString("base64url")}`;
    };
    const tokenRequest = (code: string, extra: Record<string, string>) => exchangeToken(new URLSearchParams({
      grant_type: "authorization_code", code, redirect_uri: CALLBACK, code_verifier: VERIFIER, resource: `${ORIGIN}/api/mcp`,
      client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer", ...extra,
    }), null);
    const params = { client_id: CHATGPT, redirect_uri: CALLBACK, response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256", state: "g1", resource: `${ORIGIN}/api/mcp` };
    const request = await readAuthorizeRequest(params);
    expect(request.client).toMatchObject({ client_id: CHATGPT, name: "ChatGPT", jwks_uri: JWKS });
    // A token meant for some other server is refused up front.
    await expect(readAuthorizeRequest({ ...params, resource: "https://other.example/mcp" })).rejects.toThrow("MCP server is");

    const back = new URL(await approveAuthorization(request, ["read", "build"]));
    expect(back.searchParams.get("iss")).toBe(ORIGIN);
    expect(back.searchParams.get("state")).toBe("g1");
    const code = back.searchParams.get("code")!;
    // Wrong key, wrong audience, expired, or someone else's identity: all refused before the code is spent.
    const { privateKey: otherKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    await expect(tokenRequest(code, { client_assertion: assertion({}, otherKey) })).rejects.toThrow("authentication failed");
    await expect(tokenRequest(code, { client_assertion: assertion({ aud: "https://other.example/token" }) })).rejects.toThrow("authentication failed");
    await expect(tokenRequest(code, { client_assertion: assertion({ exp: Math.floor(Date.now() / 1000) - 600 }) })).rejects.toThrow("authentication failed");
    await expect(tokenRequest(code, { client_assertion: assertion({ iss: "https://claude.ai/oauth/mcp-oauth-client-metadata" }) })).rejects.toThrow(/authentication failed|Unknown client/);
    const tokens = await tokenRequest(code, { client_assertion: assertion({}) });
    expect(tokens).toMatchObject({ token_type: "Bearer", scope: "read build" });
    expect(state.mcp_connections[0]).toMatchObject({ name: "ChatGPT", client_id: CHATGPT });
    // Refreshing signs a fresh assertion the same way.
    const refreshed = await exchangeToken(new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer", client_assertion: assertion({ jti: "j2" }) }), null);
    expect(refreshed.access_token).not.toBe(tokens.access_token);
    // The decline path names the issuer too.
    expect(new URL(redirectWith(CALLBACK, { error: "access_denied", state: "g1" })).searchParams.get("iss")).toBe(ORIGIN);
  });

  it("lets a registered desktop app come back on a new port", async () => {
    const client = await registerClient({ client_name: "Codex", redirect_uris: ["http://127.0.0.1:55202/callback/abc"] });
    const request = await readAuthorizeRequest({ client_id: client.client_id, redirect_uri: "http://127.0.0.1:50997/callback/abc", response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256" });
    expect(request.redirectUri).toBe("http://127.0.0.1:50997/callback/abc");
  });

  it("asks the signed-in owner, over the store's own origin", async () => {
    const client = await registerClient({ client_name: "Claude", redirect_uris: [REDIRECT] });
    const body = new URLSearchParams({ client_id: client.client_id, redirect_uri: REDIRECT, response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256", state: "s1", decision: "approve" });
    body.append("grant", "read"); body.append("grant", "research");
    const post = (origin = ORIGIN) => authorizePost(new Request(`${ORIGIN}/api/oauth/authorize`, { method: "POST", headers: { origin, "Content-Type": "application/x-www-form-urlencoded" }, body }));

    expect((await post()).status).toBe(401);
    jar.set("veilcode_owner", "owner-token");
    expect((await post("https://evil.example")).status).toBe(403);
    const approved = await post();
    expect(approved.status).toBe(303);
    expect(new URL(approved.headers.get("location")!).searchParams.get("code")).toMatch(/^vcac_/);
    expect(state.mcp_connections[0]).toMatchObject({ name: "Claude", scopes: ["read", "research"] });

    // A real browser form post under the site's no-referrer policy: Origin is "null", and the browser
    // itself marks the request same-origin. A cross-site page can't fake that header.
    const browserPost = (site: string) => authorizePost(new Request(`${ORIGIN}/api/oauth/authorize`, {
      method: "POST", headers: { origin: "null", "sec-fetch-site": site, "Content-Type": "application/x-www-form-urlencoded" }, body,
    }));
    expect((await browserPost("same-origin")).status).toBe(303);
    expect((await browserPost("cross-site")).status).toBe(403);

    body.set("decision", "deny");
    const denied = new URL((await post()).headers.get("location")!);
    expect(denied.searchParams.get("error")).toBe("access_denied");
    expect(denied.searchParams.get("state")).toBe("s1");
  });

  it("publishes the metadata MCP clients discover, and the token and registration endpoints", async () => {
    expect(await resourceMetadata().json()).toMatchObject({ resource: `${ORIGIN}/api/mcp`, authorization_servers: [ORIGIN] });
    expect(await serverMetadata().json()).toMatchObject({
      authorization_endpoint: `${ORIGIN}/oauth/authorize`, code_challenge_methods_supported: ["S256"], registration_endpoint: `${ORIGIN}/api/oauth/register`,
      client_id_metadata_document_supported: true, token_endpoint_auth_methods_supported: expect.arrayContaining(["none"]),
    });

    const registered = await registerPost(new Request(`${ORIGIN}/api/oauth/register`, { method: "POST", body: JSON.stringify({ client_name: "Codex", redirect_uris: ["http://127.0.0.1:5555/cb"] }) }));
    expect(registered.status).toBe(201);
    expect(registered.headers.get("access-control-allow-origin")).toBe("*");

    const bad = await tokenPost(new Request(`${ORIGIN}/api/oauth/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=password&client_id=nope" }));
    expect(bad.status).toBe(401);
    expect(await bad.json()).toMatchObject({ error: "invalid_client" });
  });
});

describe("the MCP endpoint", () => {
  it("reports a workspace's email series, all off to begin with, and nobody else's", async () => {
    const reader = await connect(["read"]), theirs = randomUUID();
    expect(await call(reader, "get_email_series")).toMatchObject({ structuredContent: { error: expect.stringMatching(/isn't installed/) } });
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "email_automations" });
    const front = seedStorefront(undefined, STORE_ID, true), other = seedStorefront(undefined, theirs, true);
    expect((await call(reader, "get_email_series", { storefront_id: front.id })).structuredContent).toMatchObject({
      stores: [{ storefrontId: front.id, canSend: false, series: ["Welcome", "Unfinished checkout", "After purchase", "Win back"].map((name) => ({ name, on: false, written: false, results: { sent: 0 } })) }],
    });
    expect((await call(reader, "get_email_series", { storefront_id: other.id })).structuredContent).toMatchObject({ error: expect.stringMatching(/isn't in this workspace/) });
  });
  it("discovers merchant workflows by scope and keeps partner operations in the dashboard", async () => {
    const readOnly = await connect(["read"]);
    const readerNames = (await rpc(readOnly, "tools/list")).body.result!.tools!.map((entry) => entry.name);
    expect(readerNames).toEqual(expect.arrayContaining(["list_workspace_apps", "get_printful_overview", "list_ads_tracking", "get_sales_by_source", "get_visits_to_sales", "get_email_series"]));
    expect(readerNames).not.toContain("start_printful_mockups");
    expect(readerNames).not.toContain("search_pinterest_trends");
    const builder = (await rpc(await connect(["read", "research", "build"]), "tools/list")).body.result!.tools!.map((entry) => entry.name);
    expect(builder).toContain("suggest_cj_options");
    expect(builder).not.toContain("list_product_suggestions");
    expect(builder).not.toContain("decide_product_suggestion");
    expect(await call(readOnly, "get_printful_overview")).toMatchObject({
      isError: true, content: [{ text: expect.stringMatching(/Install the Printful .*app/) }],
    });
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "printful" });
    state.workspace_apps.push({ store_id: "another-workspace", app_key: "pinterest" });
    expect((await call(readOnly, "list_workspace_apps")).structuredContent).toMatchObject({
      apps: [expect.objectContaining({ key: "printful" })],
    });
    const full = await connect(["read", "research", "build", "manage"]);
    const tools = (await rpc(full, "tools/list")).body.result!.tools!;
    const names = tools.map((entry) => entry.name);
    expect(names).toEqual(expect.arrayContaining(["decide_product_suggestion", "list_printful_catalog", "create_printful_product_draft", "search_pinterest_trends", "create_pinterest_pin_draft"]));
    expect(tools.find((entry) => entry.name === "start_printful_mockups")).toMatchObject({
      inputSchema: { properties: { placements: { items: { properties: { position: { properties: {
        width: { description: expect.stringContaining("inches") }, height: { description: expect.stringContaining("inches") },
        top: { description: expect.stringContaining("inches") }, left: { description: expect.stringContaining("inches") },
      } } } } } } },
    });
    expect(names).not.toContain("submit_printful_order");
    expect(names).not.toContain("approve_pinterest_pin");
  });

  it("requests regional Printful variants and returns prices from later pages", async () => {
    vi.stubEnv("PRINTFUL_CLIENT_ID", "fixture-printful-client");
    vi.stubEnv("PRINTFUL_SECRET_KEY", "fixture-printful-secret");
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "printful" });
    state.printful_connections.push({
      store_id: STORE_ID, status: "connected", expires_at: new Date(Date.now() + 3600_000).toISOString(),
      access_token: seal("fixture-token", "fixture-printful-secret", "printful-oauth"),
    });
    const priceOffsets: string[] = [];
    vi.stubGlobal("fetch", async (input: string) => {
      const url = new URL(input);
      if (url.searchParams.get("selling_region_name") !== "north_america") {
        return Response.json({ detail: "Selling region not found" }, { status: 400 });
      }
      if (url.pathname.endsWith("/catalog-variants")) {
        return Response.json({ data: [{ id: 473, name: "Black / M" }, { id: 629, name: "White / XL" }] });
      }
      if (url.pathname.endsWith("/prices")) {
        const offset = url.searchParams.get("offset")!;
        priceOffsets.push(offset);
        const variant = offset === "0" ? { id: 473, price: "9.63" } : { id: 629, price: "10.75" };
        return Response.json({
          data: { currency: "USD", variants: [{ id: variant.id, techniques: [{ technique_key: "dtg", price: variant.price }] }] },
          paging: { total: 2 },
        });
      }
      if (url.pathname.endsWith("/mockup-styles")) return Response.json({ data: [] });
      return Response.json({ data: { id: 12, name: "Gildan 64000" } });
    });
    try {
      const result = await call(await connect(["research"]), "get_printful_catalog_product", { catalogProductId: 12 });
      expect(result.structuredContent).toMatchObject({ currency: "usd", prices: { 473: { dtg: 963 }, 629: { dtg: 1075 } } });
      expect(priceOffsets).toEqual(["0", "1"]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("binds Printful mockup tasks to the workspace and creates only a product draft", async () => {
    vi.stubEnv("PRINTFUL_SECRET_KEY", "fixture-printful-secret");
    const mockedStart = vi.spyOn(printful, "startMockups").mockResolvedValue({ taskId: 123 });
    const mockedResult = vi.spyOn(printful, "mockupResult").mockResolvedValue({
      status: "completed", mockups: [{ variantId: 42, placement: "front", url: "https://cdn.printful.com/mockup.jpg" }], problem: null,
    });
    const mockedCreate = vi.spyOn(printful, "createPrintfulProduct").mockResolvedValue({ productId: "example-product" });
    const mockedCatalog = vi.spyOn(printful, "catalogProduct").mockResolvedValue({
      variants: [{ id: 42, name: "Black / M", color: "Black", size: "M" }, { id: 43, name: "Black / L", color: "Black", size: "L" }],
      prices: { 42: { dtg: 963 }, 43: { dtg: 963 } },
    } as unknown as Awaited<ReturnType<typeof printful.catalogProduct>>);
    try {
      state.workspace_apps.push({ store_id: STORE_ID, app_key: "printful" });
      state.printful_connections.push({ store_id: STORE_ID, mockup_available_at: null });
      const token = await connect(["build"]);
      const started = await call(token, "start_printful_mockups", {
        catalogProductId: 5, technique: "dtg", variantIds: [42],
        placements: [{ placement: "front", url: "https://example.com/art.png", position: { top: 0, left: 0, width: 12, height: 16 } }],
      });
      const task = String(started.structuredContent?.task);
      expect(started.structuredContent).toMatchObject({ status: "queued", jobId: task });
      expect(send).toHaveBeenCalledWith("printful-mockups", { jobId: task }, { idempotencyKey: task });
      expect(mockedStart).not.toHaveBeenCalled();
      await expect(assistantMockupResult("another-workspace", "fixture-printful-secret", task)).rejects.toThrow(/this workspace/);
      expect(mockedResult).not.toHaveBeenCalled();
      expect((await call(token, "create_printful_product_draft", { task, name: "Example shirt", variants: [{ id: 42, price: 2900 }] })).structuredContent)
        .toMatchObject({ error_code: "PRINTFUL_MOCKUP_PENDING", retryable: true });
      mockedStart.mockRejectedValueOnce(new HttpError(429, "Printful is busy.", {
        error_code: "PRINTFUL_RATE_LIMITED", retry_after_seconds: 75, retryable: true,
      }));
      await expect(processPrintfulMockup({ jobId: task })).rejects.toMatchObject({ afterSeconds: 75 });
      expect((await call(token, "get_printful_mockups", { task })).structuredContent)
        .toMatchObject({ status: "queued", error: { error_code: "PRINTFUL_RATE_LIMITED", retry_after_seconds: 75 } });
      state.printful_mockup_jobs[0].next_attempt_at = new Date(0).toISOString();
      state.printful_connections[0].mockup_available_at = null;
      await expect(processPrintfulMockup({ jobId: task })).rejects.toMatchObject({ afterSeconds: 8 });
      expect(mockedStart).toHaveBeenCalledWith(STORE_ID, expect.objectContaining({ catalogProductId: 5 }));
      state.printful_mockup_jobs[0].next_attempt_at = new Date(0).toISOString();
      await processPrintfulMockup({ jobId: task });
      await processPrintfulMockup({ jobId: task });
      expect(mockedResult).toHaveBeenCalledTimes(1);
      const short = await call(token, "create_printful_product_draft", { task, name: "Example shirt", variants: [{ id: 42, price: 2900 }] });
      expect(short.structuredContent).toMatchObject({ error_code: "PRINTFUL_SIZES_MISSING" });
      expect(JSON.stringify(short.content)).toContain("Black / L (variant 43)");
      expect(mockedCreate).not.toHaveBeenCalled();
      await call(token, "create_printful_product_draft", { task, name: "Example shirt", limitedSizes: true, variants: [{ id: 42, price: 2900 }] });
      expect(mockedCreate).toHaveBeenCalledTimes(1);
      const result = await call(token, "create_printful_product_draft", {
        task, name: "Example shirt", variants: [{ id: 42, price: 2900 }, { id: 43, price: 2900 }],
      });
      expect(result.structuredContent).toMatchObject({ status: "draft", productId: "example-product" });
      expect(mockedCreate).toHaveBeenCalledWith(STORE_ID, expect.objectContaining({ catalogProductId: 5, mockups: [expect.objectContaining({ variantId: 42 })] }));
    } finally {
      mockedStart.mockRestore();
      mockedResult.mockRestore();
      mockedCreate.mockRestore();
      mockedCatalog.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it("saves a new Printful draft without a shipping promotion", async () => {
    vi.stubEnv("PRINTFUL_CLIENT_ID", "fixture-printful-client");
    vi.stubEnv("PRINTFUL_SECRET_KEY", "fixture-printful-secret");
    state.printful_connections.push({
      store_id: STORE_ID, status: "connected", expires_at: new Date(Date.now() + 3600_000).toISOString(),
      access_token: seal("fixture-token", "fixture-printful-secret", "printful-oauth"),
    });
    vi.stubGlobal("fetch", async (input: string) => {
      const path = new URL(input).pathname;
      if (path.endsWith(".jpg")) return new Response(new Uint8Array([255, 216, 255, 224]));
      if (path.endsWith("/catalog-variants")) return Response.json({ data: [{ id: 42, name: "Black / M", color: "Black", size: "M" }] });
      if (path.endsWith("/prices")) return Response.json({ data: { currency: "USD", variants: [{ id: 42, techniques: [{ technique_key: "dtg", price: "9.63" }] }] } });
      if (path.endsWith("/mockup-styles")) return Response.json({ data: [] });
      return Response.json({ data: { id: 998, name: "Example shirt" } });
    });
    try {
      await databaseRpc.withImplementation(async (_name, args) => ({ data: String(args.p_product_id), error: null }), async () => {
        await printful.createPrintfulProduct(STORE_ID, {
          name: "Example shirt", catalogProductId: 998, technique: "dtg", variants: [{ id: 42, price: 2900 }],
          placements: [{ placement: "front", url: `${storefrontMediaBase()}${STORE_ID}/printful/00000000-0000-4000-8000-000000000000.png`, position: { width: 12, height: 16, top: 0, left: 0 } }],
          mockups: [{ variantId: 42, url: "https://cdn.printful.com/mockup.jpg" }],
        });
      });
      expect(databaseRpc).toHaveBeenCalledWith("create_printful_draft", expect.objectContaining({
        p_product: expect.objectContaining({ page: expect.objectContaining({ sections: expect.not.arrayContaining([
          expect.objectContaining({ type: "announcement" }),
        ]) }) }),
      }));
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("rejects print dimensions outside the selected area before requesting a mockup", async () => {
    vi.stubEnv("PRINTFUL_CLIENT_ID", "fixture-printful-client");
    vi.stubEnv("PRINTFUL_SECRET_KEY", "fixture-printful-secret");
    state.printful_connections.push({
      store_id: STORE_ID, status: "connected", expires_at: new Date(Date.now() + 3600_000).toISOString(),
      access_token: seal("fixture-token", "fixture-printful-secret", "printful-oauth"),
    });
    const provider = vi.fn().mockResolvedValue(Response.json({
      data: [{ placement: "front", display_name: "Front", technique: "dtg", print_area_width: 12, print_area_height: 16 }],
    }));
    vi.stubGlobal("fetch", provider);
    try {
      await expect(printful.startMockups(STORE_ID, {
        catalogProductId: 999, technique: "dtg", variantIds: [42],
        placements: [{ placement: "front", url: `${storefrontMediaBase()}${STORE_ID}/printful/00000000-0000-4000-8000-000000000000.png`,
          position: { top: 1, left: 0, width: 12, height: 16 } }],
      })).rejects.toMatchObject({ status: 400, details: { error_code: "PRINTFUL_INVALID_PLACEMENT" } });
      expect(provider).toHaveBeenCalledTimes(1);
      expect(provider.mock.calls[0][0]).toContain("/mockup-styles");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("turns away callers without a valid token and says where to sign in", async () => {
    const response = await rpc(null, "tools/list");
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe(`Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/api/mcp"`);
    const wrong = await rpc("vcs_not-a-real-token-at-all-000000", "tools/list");
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get("www-authenticate")).toMatch(/^Bearer error="invalid_token".*resource_metadata=/);

    const token = await connect();
    await revokeConnection(state.mcp_connections[0].id as string);
    expect((await rpc(token, "tools/list")).status).toBe(401);
  });

  it("offers only the tools a connection's access allows", async () => {
    const readOnly = await connect(["read"]);
    const names = (await rpc(readOnly, "tools/list")).body.result!.tools!.map((tool) => tool.name);
    expect(names).toEqual(expect.arrayContaining(["get_store_overview", "list_orders", "get_order", "list_products", "get_store", "list_research_ideas"]));
    expect(names).not.toContain("save_research_idea");
    expect(names).not.toContain("save_store_draft");

    const builder = (await rpc(await connect(["read", "research", "build"]), "tools/list")).body.result!.tools!;
    const importFile = builder.find((tool) => tool.name === "import_file") as unknown as { _meta?: Record<string, unknown> };
    expect(importFile._meta).toEqual({ "openai/fileParams": ["file"] });
    expect(builder.map((tool) => tool.name)).not.toContain("publish_store");
  });

  it("reports performance, and keeps customer details out of lists", async () => {
    seedOrder({ email: "jane@example.com", amount_total: 2900, product_snapshot: { name: "Studio Kit" } as never, stripe_session_id: "cs_test_aaaa1111bbbb" });
    seedOrder({
      email: "sam@example.com", amount_total: 4900, stripe_session_id: "cs_test_cccc2222dddd", kind: "physical", fulfillment_status: "needs_ordering", customer_name: "Sam Lee",
      shipping_address: { name: "Sam Lee", line1: "1 Main St", line2: null, city: "Austin", state: "TX", postal_code: "78701", country: "US", phone: null },
      physical_snapshot: { brand: { name: "Glow", supportEmail: null }, currency: "usd", items: [{ productId: "p", variantId: "v", name: "Glow Lamp", variantLabel: "Black", sku: null, unitAmount: 4900, quantity: 1, imagePath: null, supplierUrl: null, supplierSku: null }], shippingOptions: [] },
    });
    const token = await connect(["read"]);

    const overview = (await call(token, "get_store_overview")).structuredContent!;
    expect(overview).toMatchObject({ ordersLast7Days: 2, needsAttention: { toOrderFromSupplier: 1, downloadEmailsNotSent: 1 } });
    expect(overview.sales).toEqual([expect.objectContaining({ currency: "USD", orders: 2, gross: "$78", net: "$78", averageOrder: "$39" })]);

    const list = await call(token, "list_orders", { status: "needs_ordering" });
    expect(list.structuredContent).toMatchObject({ count: 1, orders: [{ ref: "2222DDDD", product: "Glow Lamp (Black)", shipTo: "US", status: "needs ordering from the supplier" }] });
    expect(JSON.stringify(list)).not.toMatch(/sam@example|Sam Lee|Main St/);

    const order = (await call(token, "get_order", { reference: "2222dddd" })).structuredContent!;
    expect(order).toMatchObject({ customer: { name: "Sam Lee", email: "sam@example.com" }, shippingAddress: "1 Main St, Austin, TX, 78701, US" });

    expect(state.mcp_activity.map((entry) => entry.tool)).toEqual(["get_store_overview", "list_orders", "get_order"]);
    const missing = await call(token, "get_order", { reference: "ZZZZZZZZ" });
    expect(missing.isError).toBe(true);
    expect(state.mcp_activity.at(-1)).toMatchObject({ tool: "get_order", ok: false });
  });

  it("saves research from anywhere onto the board", async () => {
    const token = await connect(["read", "research"]);
    const saved = await call(token, "save_research_idea", {
      title: "Notion client portal template", kind: "digital", target_price_cents: 2900,
      ads: [{ url: "https://www.tiktok.com/@maker/video/1", page: "maker", startedAt: "2026-09-01", note: "3 versions" }],
    });
    expect(saved.structuredContent).toMatchObject({ idea: { kind: "digital", stage: "saved", target_price: 2900, ads: [expect.objectContaining({ page: "maker", source: "manual" })] } });
    const id = (saved.structuredContent!.idea as { id: string }).id;
    expect((await call(token, "update_research_idea", { id, stage: "researching" })).structuredContent).toMatchObject({ idea: { stage: "researching" } });
    const board = (await call(token, "list_research_ideas")).structuredContent!;
    expect(board.ideas).toEqual([expect.objectContaining({ title: "Notion client portal template", kind: "digital", profitPerSale: "$27.86" })]);
  });

  it("builds draft stores, adds images, and never touches a live store", async () => {
    storageList.mockResolvedValue({ data: [], error: null });
    upload.mockResolvedValue({ data: {}, error: null });
    const token = await connect();
    const created = (await call(token, "create_store", { name: "Glow Lamp", slug: "glow-lamp", theme: "bold-dark" })).structuredContent!;
    const productId = created.productId as string;

    const store = (await call(token, "get_store", { product_id: productId })).structuredContent!;
    expect(store).toMatchObject({ editable: true, status: "draft" });
    expect(store.guide).toContain("save_store_draft");

    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(80)]);
    const image = (await call(token, "import_file", { product_id: productId, purpose: "store_media", base64: png.toString("base64") })).structuredContent!;
    expect(image).toMatchObject({ kind: "image" });
    expect(image.path).toMatch(new RegExp(`${productId}/media/[0-9a-f-]+\\.png$`));
    const notImage = await call(token, "import_file", { product_id: productId, purpose: "store_media", base64: Buffer.from("hello world, not an image").toString("base64") });
    expect(notImage.isError).toBe(true);

    const document = store.document as Record<string, unknown>;
    const saved = (await call(token, "save_store_draft", { document: { ...document, tagline: "Light that sets the mood", status: "published" } })).structuredContent!;
    expect(saved).toMatchObject({ status: "draft", slug: "glow-lamp" });
    expect(state.products.find((product) => product.id === productId)).toMatchObject({ tagline: "Light that sets the mood", status: "draft" });

    const live = seedProduct({ kind: "physical", slug: "live-one", status: "published" });
    const refused = await call(token, "save_store_draft", { document: { ...document, id: live.id } });
    expect(refused.isError).toBe(true);
    expect(state.products.find((product) => product.id === live.id)).toEqual(live);
  });
});

describe("with the official MCP client", () => {
  it("initialises, lists tools and calls one over Streamable HTTP", async () => {
    const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
    const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
    const token = await connect(["read"]);
    // The client's requests go straight to the route handler, as they would over the network.
    const fetchToRoute = (async (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      if (request.method === "POST") return mcpPost(request);
      return new Response(null, { status: 405 });
    }) as typeof fetch;
    const client = new Client({ name: "test-client", version: "1.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${ORIGIN}/api/mcp`), { fetch: fetchToRoute, requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
    expect(client.getServerVersion()).toMatchObject({ name: "podstore" });
    expect(client.getInstructions()).toContain("Your connection grants access only to this workspace.");
    const { tools } = await client.listTools();
    expect(tools.find((tool) => tool.name === "list_orders")?.annotations).toMatchObject({ readOnlyHint: true });
    const result = await client.callTool({ name: "list_products", arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ products: [] });
    await client.close();
  });
});

describe("digital product drafts", () => {
  it("creates and edits a draft, linked to its research idea, and leaves live products alone", async () => {
    const token = await connect();
    const idea = (await call(token, "save_research_idea", { title: "Client onboarding kit", kind: "digital" })).structuredContent!.idea as { id: string };
    const draft = await call(token, "create_digital_product_draft", {
      name: "Client Onboarding Kit", slug: "client-onboarding-kit", tagline: "Start every project right", price_cents: 2400, includes: ["Welcome email", "Kickoff agenda"], research_idea_id: idea.id,
    });
    expect(draft.isError).toBeFalsy();
    expect(draft.structuredContent).toMatchObject({ status: "draft", price: 2400, priceLabel: "$24", includes: ["Welcome email", "Kickoff agenda"], hasDownload: false });
    expect(state.research_products[0]).toMatchObject({ store_product_id: draft.structuredContent!.id, stage: "testing" });

    const edited = await call(token, "update_digital_product_draft", { product_id: draft.structuredContent!.id, description: "Everything to onboard a client in one afternoon." });
    expect(edited.structuredContent).toMatchObject({ description: "Everything to onboard a client in one afternoon.", price: 2400 });

    const live = seedProduct({ status: "published" });
    const refused = await call(token, "update_digital_product_draft", { product_id: live.id, name: "Changed" });
    expect(refused.isError).toBe(true);
    expect(state.products.find((product) => product.id === live.id)!.name).toBe("Studio Kit");
  });
});

describe("email campaigns from assistants", () => {
  it("saves and revises a draft showcasing published products, and never sends it", async () => {
    const token = await connect();
    const live = seedProduct({ status: "published", slug: "ai-workflow", name: "AI Workflow System" });
    const draftOnly = seedProduct({ status: "draft", slug: "kickoff", name: "Lead to Kickoff" });
    const saved = await call(token, "save_email_campaign_draft", {
      subject: "Two systems for a calmer week",
      body: "Hello,\n\nHere is what we made.",
      product_ids: [live.id, draftOnly.id],
    });
    expect(saved.isError).toBeFalsy();
    expect(saved.structuredContent).toMatchObject({
      campaign: { status: "draft", subject: "Two systems for a calmer week", productIds: [live.id, draftOnly.id] },
      showcased: [{ id: live.id, name: "AI Workflow System" }],
      notShown: [draftOnly.id],
      editorUrl: "/admin/campaigns",
    });
    const id = (saved.structuredContent!.campaign as { id: string }).id;
    const revised = await call(token, "save_email_campaign_draft", { campaign_id: id, subject: "Updated", body: "Hi again." });
    expect(revised.structuredContent).toMatchObject({ campaign: { id, subject: "Updated", status: "draft" } });
    expect(state.email_campaigns).toHaveLength(1);
    const listed = await call(token, "list_email_campaigns");
    expect(listed.structuredContent).toMatchObject({ campaigns: [{ id, subject: "Updated" }] });
    const bad = await call(token, "save_email_campaign_draft", { subject: "x", body: "y", button_label: "Go" });
    expect(bad.isError).toBe(true);
  });

  it("needs build access to write a draft", async () => {
    const token = await connect(["read"]);
    const result = await call(token, "save_email_campaign_draft", { subject: "x", body: "y" });
    expect(result.isError).toBe(true);
    expect(state.email_campaigns).toHaveLength(0);
  });
});

describe("files from assistants", () => {
  it("only downloads from public https addresses", async () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "192.168.0.10", "172.20.1.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "::ffff:127.0.0.1"]) expect(privateAddress(address)).toBe(true);
    for (const address of ["8.8.8.8", "104.16.1.1", "2606:4700::1111"]) expect(privateAddress(address)).toBe(false);
    await expect(downloadFile("http://example.com/a.png")).rejects.toThrow("https");
    await expect(downloadFile("https://169.254.169.254/latest/meta-data")).rejects.toThrow("private");
    await expect(downloadFile("https://localhost/a.png")).rejects.toThrow("private");
  });

  it("joins a file sent in pieces, in order", async () => {
    const product = seedProduct({ kind: "physical", status: "draft" });
    const token = await connect();
    const caller = (await verifyBearer(`Bearer ${token}`))!;
    const bytes = Buffer.from("0123456789abcdefghij0123456789abcdefghij");
    const encoded = bytes.toString("base64");
    const { uploadId } = await startUpload(caller.connection.id, product.id, "photo.png", bytes.length);
    await expect(appendUpload(caller.connection.id, uploadId, 1, encoded.slice(0, 8))).rejects.toThrow("piece 0");
    await expect(appendUpload(caller.connection.id, uploadId, 0, encoded.slice(0, 7))).rejects.toThrow("multiples of 4");
    await appendUpload(caller.connection.id, uploadId, 0, encoded.slice(0, 24));
    await appendUpload(caller.connection.id, uploadId, 0, encoded.slice(0, 24)); // a resend is harmless
    await appendUpload(caller.connection.id, uploadId, 1, encoded.slice(24));
    const other = (await verifyBearer(`Bearer ${await connect()}`))!;
    await expect(finishUpload(other.connection.id, uploadId)).rejects.toThrow("wasn't found");
    expect(Buffer.from((await finishUpload(caller.connection.id, uploadId)).bytes).toString()).toBe(bytes.toString());
    expect(state.mcp_uploads).toEqual([]);
  });
});
