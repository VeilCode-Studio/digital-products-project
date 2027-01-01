import "server-only";
import { Resend } from "resend";
import { getSupabase } from "./supabase";
import { getDeployment, getEnv } from "./env";
import { getOwnerId } from "./auth";
import { emailAllowed } from "./deployment-rules";
import { HttpError } from "./http";
import { ORDERS_EMAIL } from "./platform-email";

// Platform-wide integrations (one key for every workspace) can stop working without any page breaking:
// CJ disabling API access only shows up as daily-job failures in the logs. Calls report what they see here,
// and the platform owner gets an email (at most once a day while it lasts), a banner in the admin and a
// status card in Platform controls. Reporting never throws: an alert must not break the call it watches.

export type IntegrationProvider = "cj" | "cj_wallet" | "domains" | "domain_orders";
export type IntegrationAlert = {
  provider: IntegrationProvider;
  status: "ok" | "failing";
  message: string;
  failing_since: string | null;
  last_failure_at: string | null;
  last_ok_at: string | null;
  alerted_at: string | null;
};

const DAY = 86_400_000;
export const INTEGRATION_NAMES: Record<IntegrationProvider, string> = { cj: "CJ Dropshipping", cj_wallet: "CJ wallet", domains: "Buying domains", domain_orders: "Domain orders" };

/**
 * True for errors that mean the account or key itself no longer works (and will keep failing until
 * someone acts), not for a missing product, a rate limit or a passing outage.
 */
export function isAccessFailure(error: unknown) {
  if (!(error instanceof HttpError)) return false;
  if (error.status === 401 || error.status === 403) return true;
  if (error.status !== 502) return false;
  return /api access|access (has been|is) (disabled|denied|revoked|suspended)|account (has been |is )?(disabled|suspended|frozen|locked)|unauthori[sz]ed|forbidden|didn't accept the api key|invalid (api )?key|apikey|token (is )?(invalid|expired)|no permission|not authori[sz]ed/i.test(error.message);
}

/** Whether a failing integration is due an email: never sent, or the last one is a day old. */
export const alertDue = (alertedAt: string | null, now = Date.now()) => !alertedAt || now - Date.parse(alertedAt) >= DAY;

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function buildIntegrationEmail(input: { provider: IntegrationProvider; kind: "failing" | "recovered"; message: string; since: string | null; link: string }) {
  const name = INTEGRATION_NAMES[input.provider];
  if (input.provider === "cj_wallet") return walletEmail(input);
  if (input.provider === "domains" || input.provider === "domain_orders") return domainEmail(input.provider, input);
  if (input.kind === "recovered") {
    const text = `${name} is working again on PodStore. Order syncing, tracking and price checks have resumed.\n\nPlatform controls: ${input.link}`;
    return {
      subject: `${name} is working again`,
      text,
      html: `<p><strong>${name} is working again on PodStore.</strong></p><p>Order syncing, tracking and price checks have resumed.</p><p><a href="${input.link}">Open Platform controls</a></p>`,
    };
  }
  const since = input.since ? new Date(input.since).toUTCString() : "just now";
  const steps = input.provider === "cj"
    ? ["Sign in to CJ Dropshipping and open Authorization → API Stores.", "If it says API Permission Frozen, press Unfreeze Access. Your keys can show Activated while the account permission is frozen.", "If the key changed, update CJ_API_KEY in Vercel (Production) and redeploy.", "Press “Check now” in Platform controls to confirm."]
    : [];
  const text = [
    `${name} stopped working on PodStore.`, "", `What it said: ${input.message}`, `Failing since: ${since}`, "",
    "Until it's fixed, CJ orders aren't placed or synced, tracking numbers don't arrive and supplier price checks are paused.", "",
    "How to fix it:", ...steps.map((s, i) => `${i + 1}. ${s}`), "", `Platform controls: ${input.link}`,
  ].join("\n");
  const html = `<p><strong>${name} stopped working on PodStore.</strong></p>
<p style="padding:12px 14px;border-radius:10px;background:#fff1f0;color:#8a1f17">${escape(input.message)}</p>
<p>Failing since ${escape(since)}. Until it's fixed, CJ orders aren't placed or synced, tracking numbers don't arrive and supplier price checks are paused.</p>
<p><strong>How to fix it</strong></p><ol>${steps.map((s) => `<li>${escape(s)}</li>`).join("")}</ol>
<p><a href="${input.link}">Open Platform controls</a></p>
<p style="color:#6b7280;font-size:12px">You'll get this at most once a day while the problem lasts, and one more email when it's working again.</p>`;
  return { subject: `Action needed: ${name} stopped working`, text, html };
}

const DOMAIN_ALERTS = {
  domains: {
    failing: "PodStore stopped selling domains", working: "Domains are on sale again",
    impact: "Buying domains is switched off for every merchant. They can still connect a domain they own.",
    steps: ["In Vercel, open Account Settings → Tokens and create a token. Scope: your team, All Projects. A token for one project can't buy domains.", "In the PodStore project, open Settings → Environment Variables and replace DOMAIN_VERCEL_TOKEN for Production.", "Redeploy production.", "Press “Check now” in Platform controls."],
  },
  domain_orders: {
    failing: "A domain order needs you", working: "Every domain order is settled",
    impact: "A merchant's money or domain is waiting on this.",
    steps: ["Open the payment in Stripe, or the domain in Vercel, and finish it there.", "PodStore notices within an hour or so. This alert then closes by itself."],
  },
};
function domainEmail(provider: keyof typeof DOMAIN_ALERTS, input: { kind: "failing" | "recovered"; message: string; link: string }) {
  const copy = DOMAIN_ALERTS[provider];
  if (input.kind === "recovered") return { subject: copy.working, text: `${copy.working}.\n\nPlatform controls: ${input.link}`, html: `<p><strong>${copy.working}.</strong></p><p><a href="${input.link}">Open Platform controls</a></p>` };
  return {
    subject: `Action needed: ${copy.failing}`,
    text: [`${copy.failing}.`, "", input.message, "", copy.impact, "", ...copy.steps.map((s, i) => `${i + 1}. ${s}`), "", `Platform controls: ${input.link}`].join("\n"),
    html: `<p><strong>${copy.failing}.</strong></p>
<p style="padding:12px 14px;border-radius:10px;background:#fff1f0;color:#8a1f17">${escape(input.message)}</p>
<p>${copy.impact}</p><ol>${copy.steps.map((s) => `<li>${escape(s)}</li>`).join("")}</ol>
<p><a href="${input.link}">Open Platform controls</a></p>
<p style="color:#6b7280;font-size:12px">You'll get this at most once a day while it lasts, and one more email when it's settled.</p>`,
  };
}

function walletEmail(input: { kind: "failing" | "recovered"; message: string; link: string }) {
  if (input.kind === "recovered") {
    return {
      subject: "Your CJ wallet can pay for orders again",
      text: `Your CJ wallet now covers the orders waiting to be placed. Place them from Fulfilment.\n\nPlatform controls: ${input.link}`,
      html: `<p><strong>Your CJ wallet now covers the orders waiting to be placed.</strong></p><p>Place them from Fulfilment.</p><p><a href="${input.link}">Open Platform controls</a></p>`,
    };
  }
  const steps = ["Open your CJ wallet (My CJ → Wallet) and add at least the amount above.", "Back in PodStore, open Fulfilment and press Order on CJ on each waiting order."];
  const text = ["Orders are waiting and your CJ wallet can't pay for them.", "", input.message, "", ...steps.map((s, i) => `${i + 1}. ${s}`), "", `Wallet details and suggested amounts: ${input.link}`].join("\n");
  const html = `<p><strong>Orders are waiting and your CJ wallet can't pay for them.</strong></p>
<p style="padding:12px 14px;border-radius:10px;background:#fff7e6;color:#7a4b00">${escape(input.message)}</p>
<ol>${steps.map((s) => `<li>${escape(s)}</li>`).join("")}</ol>
<p><a href="${input.link}">See suggested top-up amounts</a></p>
<p style="color:#6b7280;font-size:12px">You'll get this at most once a day while orders are waiting, and one more email when the wallet covers them.</p>`;
  return { subject: "Action needed: top up your CJ wallet", text, html };
}

async function emailOwner(provider: IntegrationProvider, kind: "failing" | "recovered", message: string, since: string | null) {
  const db = getSupabase(), deployment = getDeployment(), env = getEnv();
  const email = (await db.auth.admin.getUserById(getOwnerId())).data.user?.email;
  if (!email || (!deployment.production && !emailAllowed(email, deployment.emailAllowlist))) return false;
  const body = buildIntegrationEmail({ provider, kind, message, since, link: new URL(provider === "cj_wallet" ? "/admin/platform#cj-wallet" : "/admin/platform#integrations", env.APP_URL).toString() });
  const { error } = await new Resend(env.RESEND_API_KEY).emails.send({
    from: `PodStore <${ORDERS_EMAIL}>`, to: email, ...body,
    subject: deployment.production ? body.subject : `[${deployment.env === "preview" ? "Preview" : "Dev"}] ${body.subject}`,
  }, { signal: AbortSignal.timeout(15_000) }).catch(() => ({ error: true }));
  return !error;
}

const table = () => getSupabase().from("integration_alerts");

/** Record that the integration's account or key is not working; emails the owner when due. */
export async function reportIntegrationFailure(provider: IntegrationProvider, message: string) {
  try {
    const now = new Date().toISOString();
    const { data: row } = await table().select("*").eq("provider", provider).maybeSingle();
    const since = row?.status === "failing" && row.failing_since ? row.failing_since : now;
    await table().upsert({ provider, status: "failing", message: message.slice(0, 300), failing_since: since, last_failure_at: now, last_ok_at: row?.last_ok_at ?? null, alerted_at: row?.status === "failing" ? row.alerted_at : null, updated_at: now });
    healthy.delete(provider);
    if (!alertDue(row?.status === "failing" ? row.alerted_at : null)) return;
    // Claim the alert before sending so two failing calls at once send one email.
    const claim = await table().update({ alerted_at: now }).eq("provider", provider).eq("status", "failing")
      .or(row?.status === "failing" && row.alerted_at ? `alerted_at.eq.${row.alerted_at}` : "alerted_at.is.null").select("provider");
    if (!claim.data?.length) return;
    if (!(await emailOwner(provider, "failing", message, since))) await table().update({ alerted_at: row?.status === "failing" ? row.alerted_at : null }).eq("provider", provider);
  } catch (error) {
    console.error("Integration alert could not be recorded", provider, error instanceof Error ? error.message.slice(0, 160) : "");
  }
}

// A working call is the common case: each server instance checks the table once every few minutes at most.
const healthy = new Map<IntegrationProvider, number>();
const RECHECK = 5 * 60_000;

/** Forget this instance's cached "healthy" mark, so the next working call updates the record. */
export const forgetIntegrationHealth = (provider: IntegrationProvider) => healthy.delete(provider);

/** Record a successful call; clears a failing alert and tells the owner it's working again. */
export async function reportIntegrationOk(provider: IntegrationProvider) {
  if (Date.now() - (healthy.get(provider) ?? 0) < RECHECK) return;
  healthy.set(provider, Date.now());
  try {
    const now = new Date().toISOString();
    const { data: row } = await table().select("status,alerted_at").eq("provider", provider).maybeSingle();
    if (row?.status !== "failing") {
      await table().upsert({ provider, status: "ok", message: "", failing_since: null, last_ok_at: now, alerted_at: null, updated_at: now });
      return;
    }
    const cleared = await table().update({ status: "ok", message: "", failing_since: null, last_ok_at: now, alerted_at: null, updated_at: now })
      .eq("provider", provider).eq("status", "failing").select("provider");
    if (cleared.data?.length && row.alerted_at) await emailOwner(provider, "recovered", "", null);
  } catch (error) {
    healthy.delete(provider);
    console.error("Integration health could not be recorded", provider, error instanceof Error ? error.message.slice(0, 160) : "");
  }
}

/** Every recorded integration, failing first. Empty when the table can't be read. */
export async function integrationAlerts(): Promise<IntegrationAlert[]> {
  const { data, error } = await table().select("provider,status,message,failing_since,last_failure_at,last_ok_at,alerted_at");
  if (error) return [];
  return ((data ?? []) as IntegrationAlert[]).sort((a, b) => (a.status === b.status ? 0 : a.status === "failing" ? -1 : 1));
}
