import "server-only";
import { getDeployment, getEnv } from "./env";
import { registrationContactSchema } from "./domain-registration-contact";
import { registrarCost, type DomainPurchase } from "./domain-purchase.types";
import { cleanProviderMessage } from "./domain-failure-log";
import { wasRenewed } from "./domain-renewal-rules";
import { providerError, vercelAccount } from "./domain-sales";
import { isAccountRefusal } from "./domain-purchase-text";

export class RegistrarFailure extends Error {
  /** `definitive`: nothing was or will be bought. `account`: about our key or account, so every merchant's order would fail. */
  constructor(public definitive: boolean, public code: string, public detail: string | null = null, public account = false) { super("Domain registration could not be confirmed."); }
}
function assertEnvironment(purchase: DomainPurchase) {
  const deployment = getDeployment();
  if (purchase.origin !== new URL(getEnv().APP_URL).origin || purchase.livemode !== /^(sk|rk)_live_/.test(getEnv().STRIPE_SECRET_KEY)) throw new RegistrarFailure(false, "environment_mismatch");
  if (purchase.livemode && (!deployment.production || process.env.DOMAIN_PURCHASE_MODE !== "live")) throw new RegistrarFailure(false, "registration_disabled");
  if (!purchase.livemode && (deployment.production || process.env.DOMAIN_PURCHASE_MODE !== "sandbox")) throw new RegistrarFailure(false, "sandbox_disabled");
}
export async function submitDomainRegistration(purchase: DomainPurchase): Promise<string> {
  assertEnvironment(purchase);
  if (!purchase.livemode) {
    if (purchase.simulation_scenario === "failure") throw new RegistrarFailure(true, "sandbox_registration_failed");
    if (purchase.simulation_scenario === "uncertain") throw new RegistrarFailure(false, "sandbox_registration_uncertain");
    return `sandbox_${purchase.id}`;
  }
  const renewal = purchase.kind === "renewal";
  const contact = registrationContactSchema.safeParse(purchase.contact);
  // A renewal keeps the contact details the registrar already has.
  if (!renewal && !contact.success) throw new RegistrarFailure(true, "contact_invalid");
  if (!process.env.DOMAIN_VERCEL_TOKEN || !process.env.DOMAIN_VERCEL_TEAM_ID) throw new RegistrarFailure(true, "registrar_not_configured");
  let response: Response;
  try {
    response = await fetch(`https://api.vercel.com/v1/registrar/domains/${encodeURIComponent(purchase.hostname)}/${renewal ? "renew" : "buy"}?teamId=${encodeURIComponent(process.env.DOMAIN_VERCEL_TEAM_ID)}`, {
      method: "POST", headers: { Authorization: `Bearer ${process.env.DOMAIN_VERCEL_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ years: purchase.years, expectedPrice: registrarCost(purchase) / 100, ...(renewal ? {} : { autoRenew: purchase.auto_renew, contactInformation: contact.data }) }),
      cache: "no-store", signal: AbortSignal.timeout(12000),
    });
  } catch { throw new RegistrarFailure(false, "registrar_timeout"); }
  if (!response.ok) {
    const { code, message } = providerError(await response.json().catch(() => null), contact.data ?? null);
    const kind = code ?? `registrar_${response.status}`;
    throw new RegistrarFailure([400,401,402,403,404,409,422].includes(response.status), kind, message, [401,402,403].includes(response.status) || isAccountRefusal(kind));
  }
  const body = await response.json().catch(() => null);
  if (typeof body?.orderId !== "string" || !body.orderId) throw new RegistrarFailure(false, "registrar_invalid_response");
  return body.orderId;
}
export async function domainRegistrationStatus(purchase: DomainPurchase): Promise<{ status: "pending" | "completed" } | { status: "failed"; code: string; message: string | null }> {
  assertEnvironment(purchase);
  if (!purchase.livemode) return { status: purchase.registrar_order_id === `sandbox_${purchase.id}` ? "completed" : "pending" };
  if (!purchase.registrar_order_id) throw new RegistrarFailure(false, "missing_registrar_order");
  const response = await fetch(`https://api.vercel.com/v1/registrar/orders/${encodeURIComponent(purchase.registrar_order_id)}?teamId=${encodeURIComponent(process.env.DOMAIN_VERCEL_TEAM_ID!)}`, {
    headers: { Authorization: `Bearer ${process.env.DOMAIN_VERCEL_TOKEN}` }, cache: "no-store", signal: AbortSignal.timeout(12000),
  }).catch(() => null);
  if (!response?.ok) throw new RegistrarFailure(false, "registrar_status_unavailable");
  const order = await response.json().catch(() => null);
  const domain = Array.isArray(order?.domains) ? order.domains.find((entry: Record<string, unknown>) => entry.domainName === purchase.hostname && entry.purchaseType === (purchase.kind === "renewal" ? "renewal" : "purchase")) : null;
  if (!domain || order.orderId !== purchase.registrar_order_id || domain.years !== purchase.years || Math.round(domain.price * 100) !== registrarCost(purchase)) throw new RegistrarFailure(false, "registrar_order_mismatch");
  if (domain.status === "completed") return { status: "completed" };
  if (["failed","refunded","refund-failed"].includes(domain.status)) {
    const said = domain.error ?? order.error;
    const { code, message } = providerError(said && typeof said === "object" ? said : { message: said }, purchase.contact);
    return { status: "failed", code: code ?? "registrar_registration_failed", message: message ?? cleanProviderMessage(`Order ${domain.status}`) };
  }
  return { status: "pending" };
}
/** After an unanswered order: whether our account now owns the domain, or it was renewed. null when Vercel can't say. */
export async function ownsRegisteredDomain(purchase: DomainPurchase): Promise<boolean | null> {
  assertEnvironment(purchase);
  if (!purchase.livemode) return false;
  const { status, body } = await vercelAccount(`/v5/domains/${encodeURIComponent(purchase.hostname)}`);
  if (status === 404) return false;
  if (status !== 200) return null;
  const domain = body?.domain as { boughtAt?: number | null; expiresAt?: number | null } | undefined;
  if (purchase.kind === "renewal") return domain?.expiresAt ? wasRenewed(purchase.renews_from!, new Date(domain.expiresAt).toISOString()) : null;
  // Connecting a domain also lists it here; only one bought since this order is this order's.
  const bought = Number(domain?.boughtAt ?? 0);
  return bought >= Date.parse(purchase.submitted_at ?? purchase.created_at) - 60_000;
}
