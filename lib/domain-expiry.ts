import "server-only";
import { Resend } from "resend";
import { getSupabase } from "./supabase";
import { getEnv } from "./env";
import { vercelAccount } from "./domain-sales";
import { renewalCost } from "./domain-provider";
import { sellingPrice } from "./domain-price";
import { domainPurchaseMode } from "./domain-purchase-mode";
import { domainMoney } from "./domain-purchase-text";
import { escapeHtml, purchaseRecipient, purchaseSender } from "./domain-purchase-email";
import { logDomainFailure } from "./domain-failure-log";
import { addYears, DAY, daysLeft, dueReminder, fullDay, wasRenewed, type OwnedDomain } from "./domain-renewal-rules";
import type { DomainPurchase } from "./domain-purchase.types";
import type { DomainPurchaseContext } from "./domain-purchase-journal";

const table = () => getSupabase().from("domain_purchases");
const IN_FLIGHT: DomainPurchase["status"][] = ["paid", "registering", "registration_pending", "registration_unknown", "registration_failed", "refund_pending"];

/** When Vercel says a domain in our account expires. `gone`: it isn't there any more. Neither: it couldn't say. */
export async function registrarExpiry(hostname: string): Promise<{ expires: string | null; gone: boolean }> {
  const { status, body } = await vercelAccount(`/v5/domains/${encodeURIComponent(hostname)}`);
  const at = (body?.domain as { expiresAt?: number | null } | undefined)?.expiresAt;
  return { expires: status === 200 && typeof at === "number" && at > 0 ? new Date(at).toISOString() : null, gone: status === 404 };
}
/** What we know without asking: the saved date, or the term that was paid for. */
export const knownExpiry = (row: DomainPurchase) => row.expires_at ? new Date(row.expires_at).toISOString() : addYears(row.registered_at ?? row.created_at, row.years);

/** The registration this workspace owns for a domain, or null. */
export async function ownedRegistration(hostname: string, context: DomainPurchaseContext): Promise<DomainPurchase | null> {
  const { data } = await table().select("*").eq("store_id", context.storeId).eq("owner_user_id", context.ownerId).eq("origin", context.origin).eq("livemode", context.livemode)
    .eq("kind", "registration").eq("status", "registered").eq("hostname", hostname).order("created_at", { ascending: false }).limit(1).maybeSingle();
  return data;
}
async function saveExpiry(row: DomainPurchase, expires: string) {
  if (row.expires_at && Date.parse(row.expires_at) === Date.parse(expires)) return;
  const { error } = await table().update({ expires_at: expires }).eq("id", row.id);
  if (error) console.error("Domain expiry could not be saved", row.id, error.message.slice(0, 160));
}
/** The date now, asked from the registrar and saved. `sure` is false when it couldn't say and the saved date is used. */
export async function currentExpiry(row: DomainPurchase): Promise<{ expires: string; gone: boolean; sure: boolean }> {
  if (!row.livemode) return { expires: knownExpiry(row), gone: false, sure: true };
  const { expires, gone } = await registrarExpiry(row.hostname);
  if (expires) await saveExpiry(row, expires);
  return { expires: expires ?? knownExpiry(row), gone, sure: !!expires };
}

/** After a registration or renewal went through: when the domain now expires. */
export async function noteExpiry(row: DomainPurchase) {
  try {
    const live = row.livemode ? (await registrarExpiry(row.hostname)).expires : null;
    if (row.kind !== "renewal") return await saveExpiry(row, live ?? knownExpiry(row));
    const owned = await ownedRegistration(row.hostname, { storeId: row.store_id, ownerId: row.owner_user_id, origin: row.origin, livemode: row.livemode });
    // The registrar's date can lag behind the order. A later date we already know is never moved back.
    const until = live && wasRenewed(row.renews_from!, live) ? live : addYears(row.renews_from!, row.years);
    if (owned && Date.parse(until) > Date.parse(knownExpiry(owned))) await saveExpiry(owned, until);
  } catch (error) { console.error("Domain expiry could not be read", row.id, error instanceof Error ? error.message.slice(0, 160) : ""); }
}

/** Every domain this workspace registered here, with its expiry. */
export async function ownedDomains(context: DomainPurchaseContext): Promise<OwnedDomain[]> {
  const mine = () => table().select("*").eq("store_id", context.storeId).eq("owner_user_id", context.ownerId).eq("origin", context.origin).eq("livemode", context.livemode);
  const [owned, renewals] = await Promise.all([
    mine().eq("kind", "registration").eq("status", "registered").order("created_at", { ascending: false }).limit(200),
    mine().eq("kind", "renewal").in("status", IN_FLIGHT).limit(50),
  ]);
  const seen = new Set<string>(), renewing = new Set((renewals.data ?? []).map((row) => row.hostname));
  return (owned.data ?? []).filter((row) => !seen.has(row.hostname) && !!seen.add(row.hostname))
    .map((row) => ({ hostname: row.hostname, expires: knownExpiry(row), renewing: renewing.has(row.hostname) }));
}

export function buildExpiryReminder(input: { domain: string; expires: string; price: number | null; link: string; now?: number }) {
  const { domain, expires, price, link } = input, left = daysLeft(expires, input.now), over = left <= 0;
  const when = left === 1 ? "tomorrow" : `in ${left} days`;
  const subject = over ? `${domain} has expired` : `${domain} expires ${when}`;
  const lead = over ? `Your domain ${domain} expired on ${fullDay(expires)}. You may still be able to renew it, but not for long.`
    : `Your domain ${domain} expires on ${fullDay(expires)}. It doesn't renew by itself.`;
  const risk = over ? "Until it's renewed, your store and email on this domain can stop working. After that, anyone can register it."
    : "If it isn't renewed, your store and email on this domain stop working, and someone else can register it.";
  const cost = price ? `Renewing costs ${domainMoney(Math.round(price * 100))}. Your card is charged only once the domain is renewed.` : "Your card is charged only once the domain is renewed.";
  return {
    subject,
    text: [lead, "", risk, "", cost, "", `Renew ${domain}: ${link}`, "", "Don't need it any more? You don't have to do anything."].join("\n"),
    html: `<div style="font-family:system-ui,sans-serif;color:#171717;line-height:1.6;max-width:560px"><p>${escapeHtml(lead)}</p><p>${escapeHtml(risk)}</p><p>${escapeHtml(cost)}</p>
<p style="margin:24px 0"><a href="${escapeHtml(link)}" style="display:inline-block;background:#2B59FF;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600">Renew ${escapeHtml(domain)}</a></p>
<p style="color:#666;font-size:13px">Don't need it any more? You don't have to do anything.</p></div>`,
  };
}

/** Once a day: emails each owner whose domain is about to expire, once per step. Stops as soon as it is renewed. */
export async function sendDomainReminders(now = Date.now()) {
  const mode = domainPurchaseMode();
  if (!mode) return { sent: 0 };
  const origin = new URL(getEnv().APP_URL).origin, livemode = mode === "live";
  const all = () => table().select("*").eq("origin", origin).eq("livemode", livemode);
  const [{ data, error }, renewals] = await Promise.all([
    // A little wider than the first reminder, so a date the registrar moved is noticed in time.
    all().eq("kind", "registration").eq("status", "registered").lt("expires_at", new Date(now + 45 * DAY).toISOString()).gt("expires_at", new Date(now - 40 * DAY).toISOString()).order("expires_at").limit(200),
    all().eq("kind", "renewal").in("status", IN_FLIGHT).limit(200),
  ]);
  if (error || renewals.error) throw new Error("Domain reminders could not be loaded");
  const renewing = new Set((renewals.data ?? []).map((row) => row.hostname));
  let sent = 0;
  const resend = new Resend(getEnv().RESEND_API_KEY);
  for (const row of data) {
    try {
      if (renewing.has(row.hostname) || !dueReminder(knownExpiry(row), now)) continue;
      const { expires, gone } = await currentExpiry(row), due = gone ? null : dueReminder(expires, now);
      const notice = `${expires.slice(0, 10)}:${due}`;
      if (!due || row.expiry_notice === notice) continue;
      // Claimed first, so two overlapping runs can't both send it.
      const claim = table().update({ expiry_notice: notice }).eq("id", row.id);
      const { data: mine } = await (row.expiry_notice ? claim.eq("expiry_notice", row.expiry_notice) : claim.is("expiry_notice", null)).select("id");
      if (!mine?.length) continue;
      const to = await purchaseRecipient(row);
      if (to === null) continue;
      const cost = await renewalCost(row.hostname).catch(() => null);
      const mail = buildExpiryReminder({ domain: row.hostname, expires, price: cost ? sellingPrice(cost.price) : null, link: new URL(`/admin/domains?renew=${encodeURIComponent(row.hostname)}`, getEnv().APP_URL).toString(), now });
      const failed = to === undefined || (await resend.emails.send({ ...purchaseSender(mail.subject), to, text: mail.text, html: mail.html },
        { idempotencyKey: `domain-expiry-${row.id}-${notice}`, signal: AbortSignal.timeout(15_000) }).catch(() => ({ error: true }))).error;
      if (failed) { await table().update({ expiry_notice: row.expiry_notice ?? null }).eq("id", row.id); logDomainFailure("notice", row, "reminder_not_sent"); }
      else sent += 1;
    } catch (failure) { console.error("Domain reminder failed", row.id, failure instanceof Error ? failure.message.slice(0, 160) : ""); }
  }
  return { sent };
}
