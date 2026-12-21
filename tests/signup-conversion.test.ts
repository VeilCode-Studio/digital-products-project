import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { resetFakes, state, signIn, signUp, resend } from "./fakes";
import { stubDevelopment } from "./env";
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (key: string) => jar.has(key) ? { value: jar.get(key) } : undefined, set: (key: string, value: string) => jar.set(key, value) }) }));
import { POST as auth } from "../app/api/auth/[action]/route";
import { POST as login } from "../app/api/admin/login/route";
import { googleAuthorization } from "../lib/google-signin";
import { signupFunnel } from "../lib/signup-events";

const request = (body: unknown) => new Request("http://localhost:3000/api/auth/x", { method: "POST", headers: { origin: "http://localhost:3000", "Content-Type": "application/json" }, body: JSON.stringify(body) });
const action = (name: string, body: unknown) => auth(request(body), { params: Promise.resolve({ action: name }) });
beforeEach(() => { resetFakes(); jar.clear(); stubDevelopment(); vi.stubEnv("WORKSPACE_ONBOARDING_ENABLED", "true"); });

it("resends the verification link without saying whether the account exists", async () => {
  const response = await action("resend", { email: "new@example.com" });
  expect(response.status).toBe(200);
  expect(resend).toHaveBeenCalledWith({ type: "signup", email: "new@example.com", options: { emailRedirectTo: "http://localhost:3000/auth/confirm" } });
  resend.mockResolvedValue({ data: {}, error: { status: 429 } });
  expect((await action("resend", { email: "new@example.com" })).status).toBe(429);
  expect((await action("resend", { email: "nope" })).status).toBe(400);
});
it("tells an unverified person to verify rather than that the password is wrong", async () => {
  signIn.mockResolvedValue({ data: { user: null, session: null }, error: { code: "email_not_confirmed" } });
  const response = await login(request({ email: "new@example.com", password: "a-long-password" }));
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ code: "unverified" });
});
it("counts a sent form and builds the funnel from the steps", async () => {
  const visitor = randomUUID(), person = randomUUID(), now = new Date().toISOString();
  signUp.mockResolvedValue({ data: {}, error: null });
  await action("signup", { name: "Shop", email: "new@example.com", password: "a-long-new-password", visitor });
  expect(state.signup_events).toMatchObject([{ event: "submitted", visitor, method: "email" }]);
  state.signup_events = [
    { event: "started", visitor, user_id: null, method: null, created_at: now },
    { event: "submitted", visitor, user_id: null, method: "email", created_at: now },
    { event: "verified", visitor: null, user_id: person, method: "google", created_at: now },
    { event: "dashboard", visitor: null, user_id: person, method: null, created_at: now },
    { event: "dashboard", visitor: null, user_id: randomUUID(), method: null, created_at: now },
  ];
  expect(await signupFunnel()).toEqual({ started: 1, submitted: 1, verified: 1, dashboard: 1, google: 1 });
});
it("starts Google sign-in with a proof only this browser holds", () => {
  const { url, verifier } = googleAuthorization();
  const params = new URL(url).searchParams;
  expect(params.get("provider")).toBe("google");
  expect(params.get("redirect_to")).toBe("http://localhost:3000/api/auth/google/callback");
  expect(params.get("code_challenge_method")).toBe("s256");
  expect(params.get("code_challenge")).not.toBe(verifier);
});
it("carries the pricing pick onto the new account and ignores anything else", async () => {
  signUp.mockResolvedValue({ data: {}, error: null });
  const account = { name: "Shop", email: "new@example.com", password: "a-long-new-password" };
  await action("signup", { ...account, plan: "grow", interval: "year" });
  expect(signUp.mock.calls.at(-1)![0].options.data).toEqual({ store_name: "Shop", chosen_plan: "grow", chosen_interval: "year" });
  await action("signup", { ...account, plan: "free", interval: "year" });
  expect(signUp.mock.calls.at(-1)![0].options.data).toEqual({ store_name: "Shop" });
});
