import "server-only";
import { getSupabase } from "./supabase";
import { getDeployment } from "./env";
import { getStripe } from "./stripe";
import { HttpError } from "./http";
import { domainPurchaseMode } from "./domain-purchase-mode";
import { DOMAIN_SALES_CLOSED } from "./domain-purchase-text";
import { cleanProviderMessage } from "./domain-failure-log";
import { forgetIntegrationHealth, reportIntegrationFailure, reportIntegrationOk } from "./integration-health";

// Whether PodStore can buy domains at all. One key buys for every merchant, so a refusal about the key or the account
// closes sales everywhere until a check passes, and the platform owner is alerted.

export type DomainSales = {
  open: boolean;
  /** The check passed although the registrar had refused, so only the platform owner can say it's fixed. */
  needsOwner: boolean;
  code: string | null; message: string | null; checkedAt: string | null;
};
/** ok: null when a provider couldn't be asked. That stops one purchase, not sales. */
type Access = { ok: true } | { ok: false | null; code: string; message: string };

const KEY = "domain_sales", OPEN_FOR = 60 * 60_000;
// Vercel has no way to ask "may this key buy?". Looking up an order that can't exist is the closest question: a key that
// may use the team's registrar orders gets "not found", any other is refused. Nothing is created or charged.
const NO_ORDER = "01JGZZZZZZZZZZZZZZZZZZZZZZ";

export const accountMessage: Record<string, string> = {
  registrar_not_configured: "The Vercel access key or team isn't set in this environment.",
  project_key: "The Vercel access key is limited to one project. Buying domains needs a key for the whole team.",
  wrong_team: "The Vercel access key belongs to another team.",
  key_expired: "The Vercel access key has expired.",
  unauthorized: "Vercel didn't accept the access key. It may have expired or been deleted.",
  stripe_permission: "The Stripe key can't charge or release held payments. Give it write access to PaymentIntents.",
};

export async function vercelAccount(path: string) {
  const url = new URL(path, "https://api.vercel.com");
  url.searchParams.set("teamId", process.env.DOMAIN_VERCEL_TEAM_ID!);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${process.env.DOMAIN_VERCEL_TOKEN}` }, cache: "no-store", signal: AbortSignal.timeout(8000) }).catch(() => null);
  return { status: response?.status ?? 0, body: response ? await response.json().catch(() => null) as Record<string, unknown> | null : null };
}
/** Vercel answers {code, message} from the registrar and {error: {code, message}} elsewhere. */
export function providerError(body: Record<string, unknown> | null, contact: Record<string, unknown> | null = null) {
  const error = (body?.error && typeof body.error === "object" ? body.error : body) as Record<string, unknown> | null;
  const code = typeof error?.code === "string" && /^[a-z0-9_-]{2,60}$/i.test(error.code) ? error.code.toLowerCase() : null;
  return { code, message: cleanProviderMessage(error?.message, contact) };
}

async function registrarAccess(): Promise<Access> {
  const team = process.env.DOMAIN_VERCEL_TEAM_ID;
  const no = (code: string, message = accountMessage[code]): Access => ({ ok: false, code, message });
  if (!process.env.DOMAIN_VERCEL_TOKEN || !team) return no("registrar_not_configured");
  const [key, order, domains] = await Promise.all([vercelAccount("/v5/user/tokens/current"), vercelAccount(`/v1/registrar/orders/${NO_ORDER}`), vercelAccount("/v5/domains?limit=1")]);
  // Vercel may refuse to describe a limited key, so this only ever adds a clearer reason.
  const token = key.status === 200 ? key.body?.token as { scope?: string; projectId?: string; expiresAt?: number | string; scopes?: { type?: string; teamId?: string }[] } | undefined : undefined;
  if (token) {
    if (token.scope === "project-only" || token.projectId) return no("project_key");
    if (token.expiresAt && Number(token.expiresAt) < Date.now()) return no("key_expired");
    if (token.scopes?.length && !token.scopes.some((s) => s.type === "user" || s.teamId === team)) return no("wrong_team");
  }
  for (const { status, body } of [order, domains]) {
    if (status !== 401 && status !== 402 && status !== 403) continue;
    const { code, message } = providerError(body), kind = code ?? `registrar_${status}`;
    return no(kind, `${accountMessage[kind] ?? "Vercel refused this access key."}${message ? ` Vercel said: ${message}` : ""}`);
  }
  if (order.status !== 404 || domains.status !== 200) return { ok: null, code: "access_unconfirmed", message: "Vercel couldn't be asked whether domains can be bought." };
  return { ok: true };
}
let stripeChecked = 0;
/** Charging a payment that doesn't exist: refused for a limited key, "no such payment" for one that may. Nothing moves. */
async function chargeAccess(): Promise<Access> {
  if (Date.now() - stripeChecked < OPEN_FOR) return { ok: true };
  try { await getStripe().paymentIntents.capture("pi_podstore_access_check", {}, { maxNetworkRetries: 0, timeout: 8000 }); }
  catch (error) {
    const { type, code, statusCode } = (error ?? {}) as { type?: string; code?: string; statusCode?: number };
    if (type === "StripePermissionError" || statusCode === 403 || statusCode === 401) return { ok: false, code: "stripe_permission", message: accountMessage.stripe_permission };
    if (code !== "resource_missing") return { ok: null, code: "access_unconfirmed", message: "Stripe couldn't be asked whether held payments can be charged." };
  }
  stripeChecked = Date.now();
  return { ok: true };
}
/** Asked before every payment and again before every order. */
export async function buyingAccess(): Promise<Access> {
  if (domainPurchaseMode() !== "live") return { ok: true };
  const [registrar, charge] = await Promise.all([registrarAccess(), chargeAccess()]);
  return registrar.ok === false ? registrar : charge.ok === false ? charge : registrar.ok === null ? registrar : charge;
}
export const forgetChargeAccess = () => { stripeChecked = 0; };

async function saved(): Promise<DomainSales | null> {
  const { data, error } = await getSupabase().from("platform_settings").select("value").eq("environment", getDeployment().env).eq("key", KEY).maybeSingle();
  if (error) throw new HttpError(503, "Domain sales couldn't be checked. Please try again.");
  return (data?.value as DomainSales | undefined) ?? null;
}
async function save(sales: DomainSales) {
  const { error } = await getSupabase().from("platform_settings").upsert({ environment: getDeployment().env, key: KEY, value: sales, updated_at: new Date().toISOString() });
  if (error) console.error("Domain sales state could not be saved", error.message.slice(0, 160));
  return sales;
}
async function close(code: string, message: string, needsOwner: boolean) {
  const sales = await save({ open: false, needsOwner, code, message, checkedAt: new Date().toISOString() });
  await reportIntegrationFailure("domains", message);
  return sales;
}

/** The registrar refused an order about our key or account: stop selling domains for every merchant. */
export async function closeDomainSales(code: string, message: string | null) {
  const access = await buyingAccess().catch(() => null);
  const said = `Vercel refused a domain order (${code})${message ? `: ${message}` : "."}`;
  return access?.ok === false ? close(access.code, access.message, false) : close(code, accountMessage[code] ? `${said} ${accountMessage[code]}` : said, true);
}

/**
 * Whether domains can be bought, checked again when the last answer is old. Sales reopen by themselves once the check
 * that failed passes; after a refusal the check can't see, only when the platform owner says so (`owner`).
 */
export async function domainSales({ fresh = false, owner = false } = {}): Promise<DomainSales> {
  const before = await saved();
  if (domainPurchaseMode() !== "live") return before ?? { open: true, needsOwner: false, code: null, message: null, checkedAt: null };
  if (before && !before.open && before.needsOwner && !owner) return before;
  if (!fresh && !owner && before && Date.now() - Date.parse(before.checkedAt ?? "") < (before.open ? OPEN_FOR : 4 * 60_000)) return before;
  if (owner) forgetChargeAccess();
  const access = await buyingAccess();
  if (access.ok === false) return close(access.code, access.message, false);
  // Nobody pays on an unanswered check, but it doesn't close sales or alert anyone either.
  if (access.ok === null) return before && !fresh ? before : { open: false, needsOwner: false, code: access.code, message: access.message, checkedAt: null };
  const sales = await save({ open: true, needsOwner: false, code: null, message: null, checkedAt: new Date().toISOString() });
  forgetIntegrationHealth("domains");
  await reportIntegrationOk("domains");
  return sales;
}

/** Before any payment: domains are on sale, and our accounts can buy one and charge for it right now. */
export async function requireDomainSales() {
  const sales = await domainSales({ fresh: true });
  if (!sales.open) throw new HttpError(503, DOMAIN_SALES_CLOSED);
}
