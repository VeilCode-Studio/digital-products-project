import "server-only";
import { Resend } from "resend";
import { getSupabase } from "./supabase";
import { getDeployment, getEnv } from "./env";
import { getOwnerId } from "./auth";
import { emailAllowed } from "./deployment-rules";
import { billingConfig, billingMode } from "./billing-access";
import { ORDERS_EMAIL, SUPPORT_EMAIL } from "./platform-email";

const DAY = 86_400_000;
export type ExpiryKind = "soon" | "final" | "expired";
type Candidate = { storeId: string; end: number; trial: boolean };

/** Which notice a workspace ending at `end` is due, or null. Soon: 3 days out. Final: 1 day out. Expired: up to 3 days after. */
export function dueNotice(end: number, now = Date.now()): ExpiryKind | null {
  const left = end - now;
  if (left <= 0) return left > -3 * DAY ? "expired" : null;
  if (left <= DAY) return "final";
  if (left <= 3 * DAY) return "soon";
  return null;
}
const escape = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const date = (ms: number) => new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" }).format(new Date(ms));

export function buildExpiryEmail(input: { kind: ExpiryKind; storeName: string; end: number; trial: boolean; link: string }) {
  const { kind, storeName, end, trial, link } = input;
  const what = trial ? "free trial" : "subscription";
  const days = Math.max(1, Math.ceil((end - Date.now()) / DAY));
  const subject = kind === "expired"
    ? `${storeName} is now offline`
    : kind === "final" ? `Your ${what} ends tomorrow: ${storeName} goes offline` : `Your ${what} ends in ${days} days`;
  const lead = kind === "expired"
    ? `Your ${what} ended on ${date(end)}, so <strong>${escape(storeName)}</strong> and any other stores in your workspace are now offline. Visitors see an “unavailable” page.`
    : `Your ${what} ends on <strong>${date(end)}</strong>. When it ends, <strong>${escape(storeName)}</strong> and any other stores in your workspace go offline, and visitors see an “unavailable” page.`;
  const cta = kind === "expired" ? "Bring my stores back online" : trial ? "Choose a plan" : "Keep my stores online";
  const html = `<div style="font-family:system-ui,sans-serif;color:#171717;line-height:1.6;max-width:560px">
<p>Hi,</p>
<p>${lead}</p>
<p style="margin:0 0 6px">Here is what stays the same:</p>
<ul style="margin:0 0 18px;padding-left:20px"><li>Your products, designs and orders are saved.</li><li>Customers can still download what they already bought.</li><li>You can sign in at any time.</li></ul>
<p style="margin:24px 0"><a href="${escape(link)}" style="display:inline-block;background:#2B59FF;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600">${cta}</a></p>
<p style="color:#666;font-size:13px">Questions? Just reply to this email.</p>
<p>PodStore</p></div>`;
  return { subject, html };
}

/** Finds workspaces ending soon or just ended and emails each owner once per notice. Run daily by /api/cron/daily. */
export async function sendExpiryNotices(now = Date.now()) {
  if (!(await billingConfig()).enabled) return { sent: 0, skipped: 0 };
  const db = getSupabase(), livemode = billingMode(), ownerId = getOwnerId();
  const found = new Map<string, Candidate>();
  const window = { from: now - 3 * DAY, to: now + 3 * DAY };
  // Trials: no subscription yet, so the end is the trial start plus 14 days.
  const stores = await db.from("stores").select("id,workspace_trial_started_at,owner_user_id")
    .gte("workspace_trial_started_at", new Date(window.from - 14 * DAY).toISOString())
    .lte("workspace_trial_started_at", new Date(window.to - 14 * DAY).toISOString()).limit(500);
  const rows = stores.data ?? [];
  const billing = rows.length ? await db.from("workspace_billing").select("*").eq("livemode", livemode).in("store_id", rows.map((r) => r.id)) : { data: [] };
  const byStore = new Map((billing.data ?? []).map((b) => [b.store_id, b]));
  for (const r of rows) {
    const b = byStore.get(r.id);
    if (r.owner_user_id === ownerId || (b && b.status !== "none") || b?.trial_used) continue;
    found.set(r.id, { storeId: r.id, end: Date.parse(r.workspace_trial_started_at!) + 14 * DAY, trial: true });
  }
  // Subscriptions: ending (cancelled or not renewing) or lapsed in the last 3 days.
  const subs = await db.from("workspace_billing").select("*").eq("livemode", livemode)
    .gte("paid_through", new Date(window.from).toISOString()).lte("paid_through", new Date(window.to).toISOString()).limit(500);
  for (const b of subs.data ?? []) {
    const end = Date.parse(b.paid_through ?? "");
    const ending = b.status === "active" ? b.cancel_at_period_end : end <= now;
    if (ending && !b.risk_hold) found.set(b.store_id, { storeId: b.store_id, end, trial: false });
  }
  const deployment = getDeployment(), env = getEnv(), resend = new Resend(env.RESEND_API_KEY);
  let sent = 0, skipped = 0;
  for (const c of found.values()) {
    const kind = dueNotice(c.end, now);
    if (!kind) continue;
    const period = new Date(c.end).toISOString();
    const done = await db.from("billing_expiry_notices").select("kind").eq("store_id", c.storeId).eq("livemode", livemode).eq("period_end", period).eq("kind", kind).maybeSingle();
    if (done.data) continue;
    const { data: store } = await db.from("stores").select("name,owner_user_id,support_email").eq("id", c.storeId).maybeSingle();
    if (!store) continue;
    const email = store.owner_user_id ? (await db.auth.admin.getUserById(store.owner_user_id)).data.user?.email : null;
    if (!email || (!deployment.production && !emailAllowed(email, deployment.emailAllowlist))) { skipped += 1; continue; }
    // Claim first so two overlapping runs cannot both send.
    const claim = await db.from("billing_expiry_notices").insert({ store_id: c.storeId, livemode, kind, period_end: period });
    if (claim.error) { skipped += 1; continue; }
    const message = buildExpiryEmail({ kind, storeName: store.name, end: c.end, trial: c.trial, link: new URL("/admin/billing", env.APP_URL).toString() });
    const { error } = await resend.emails.send({
      from: `PodStore <${ORDERS_EMAIL}>`, replyTo: SUPPORT_EMAIL, to: email, ...message,
      subject: deployment.production ? message.subject : `[${deployment.env === "preview" ? "Preview" : "Dev"}] ${message.subject}`,
    }, { idempotencyKey: `expiry-${c.storeId}-${kind}-${period}`, signal: AbortSignal.timeout(15_000) }).catch(() => ({ error: true }));
    if (error) {
      await db.from("billing_expiry_notices").delete().eq("store_id", c.storeId).eq("livemode", livemode).eq("kind", kind).eq("period_end", period);
      skipped += 1;
    } else sent += 1;
  }
  return { sent, skipped };
}
