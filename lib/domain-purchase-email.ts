import "server-only";
import { Resend } from "resend";
import { getSupabase } from "./supabase";
import { getDeployment, getEnv } from "./env";
import { emailAllowed } from "./deployment-rules";
import { ORDERS_EMAIL, SUPPORT_EMAIL } from "./platform-email";
import { domainMoney, failureReason, moneyBack } from "./domain-purchase-text";
import type { DomainPurchase } from "./domain-purchase.types";

export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" }).format(new Date(iso));

/** The same facts as the Domains page: which domain, how much, when, why, and where the money is. */
export function buildDomainFailureEmail(row: DomainPurchase, link: string) {
  const money = moneyBack(row)!, reason = failureReason(row) ?? "The registrar couldn't complete the order.", done = row.kind === "renewal" ? "renewed" : "registered";
  const facts: [string, string][] = [["Domain", row.hostname], ["Amount", domainMoney(row.amount)], ["Date", day(row.created_at)], ["What happened", reason], [money.label, money.detail],
    ...(money.reference ? [["Bank reference", money.reference] as [string, string]] : [])];
  const subject = row.refund_kind === "released" ? `${row.hostname} wasn't ${done}, and you weren't charged` : `${row.hostname} wasn't ${done}, and your payment was returned`;
  const intro = `We couldn't ${row.kind === "renewal" ? "renew" : "register"} ${row.hostname} for you. We're sorry about that.`;
  return {
    subject,
    text: [intro, "", ...facts.map(([k, v]) => `${k}: ${v}`), "", `See it on your Domains page: ${link}`, "", `Questions? Reply to this email or write to ${SUPPORT_EMAIL}.`].join("\n"),
    html: `<p>${escapeHtml(intro)}</p><table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;line-height:1.5">${facts.map(([k, v]) => `<tr><td style="padding:7px 18px 7px 0;color:#6b7280;vertical-align:top;white-space:nowrap">${escapeHtml(k)}</td><td style="padding:7px 0">${escapeHtml(v)}</td></tr>`).join("")}</table>
<p><a href="${escapeHtml(link)}">Open your Domains page</a></p><p style="color:#6b7280;font-size:13px">Questions? Reply to this email or write to ${SUPPORT_EMAIL}.</p>`,
  };
}

/** The account that paid, never the registrant contact. null: nobody to write to, or a test address that may not be used. undefined: couldn't be looked up. */
export async function purchaseRecipient(row: Pick<DomainPurchase, "owner_user_id">): Promise<string | null | undefined> {
  const { data, error } = await getSupabase().auth.admin.getUserById(row.owner_user_id);
  if (error) return undefined;
  const to = data.user?.email, deployment = getDeployment();
  return !to || (!deployment.production && !emailAllowed(to, deployment.emailAllowlist)) ? null : to;
}
export const purchaseSender = (subject: string) => ({ from: `PodStore <${ORDERS_EMAIL}>`, replyTo: SUPPORT_EMAIL, subject: getDeployment().production ? subject : `[Test] ${subject}` });

/** False when it couldn't be sent, so it's tried again. */
export async function sendDomainFailureEmail(row: DomainPurchase): Promise<boolean> {
  const env = getEnv(), to = await purchaseRecipient(row);
  if (to === undefined) return false;
  if (to === null) return true;
  const body = buildDomainFailureEmail(row, new URL("/admin/domains", env.APP_URL).toString());
  const { error } = await new Resend(env.RESEND_API_KEY).emails.send({
    ...purchaseSender(body.subject), to, text: body.text, html: body.html,
  }, { idempotencyKey: `domain-failure-${row.id}`, signal: AbortSignal.timeout(15_000) }).catch(() => ({ error: true }));
  return !error;
}
