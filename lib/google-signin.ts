import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { getEnv } from "./env";
import { onboardingEnabled } from "./onboarding-mode";

export const PKCE_COOKIE = "veilcode_pkce";
/** The pricing-page pick, kept beside the verifier: the return address must match Supabase's allow list exactly. */
export const PLAN_COOKIE = "veilcode_plan";
let cached: { on: boolean; until: number } | undefined;

/** The button appears once Google is switched on in Supabase Auth; nothing else to configure here. */
export async function googleSignInEnabled() {
  if (!onboardingEnabled()) return false;
  if (cached && cached.until > Date.now()) return cached.on;
  let on = false;
  try {
    const env = getEnv();
    const response = await fetch(`${env.SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY }, signal: AbortSignal.timeout(3000), cache: "no-store" });
    on = response.ok && (await response.json())?.external?.google === true;
  } catch { /* offer email only */ }
  cached = { on, until: Date.now() + 60_000 };
  return on;
}

/** PKCE: only the browser holding the verifier cookie can turn the returned code into a session. */
export function googleAuthorization() {
  const env = getEnv(), verifier = randomBytes(48).toString("base64url");
  const url = new URL(`${env.SUPABASE_URL}/auth/v1/authorize`);
  url.search = new URLSearchParams({
    provider: "google",
    redirect_to: `${env.APP_URL}/api/auth/google/callback`,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "s256",
  }).toString();
  return { url: url.toString(), verifier };
}

export async function exchangeGoogleCode(code: string, verifier: string) {
  const env = getEnv();
  const response = await fetch(`${env.SUPABASE_URL}/auth/v1/token?grant_type=pkce`, {
    method: "POST",
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
    cache: "no-store",
  });
  if (!response.ok) return null;
  const session = await response.json();
  return typeof session?.access_token === "string" && typeof session.refresh_token === "string"
    ? { access_token: session.access_token as string, refresh_token: session.refresh_token as string, expires_in: Number(session.expires_in) || 3600 }
    : null;
}
