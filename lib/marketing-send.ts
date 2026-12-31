import "server-only";
import { randomUUID } from "node:crypto";
import { getSupabase } from "./supabase";
import { getDeployment, getEnv } from "./env";
import { emailAllowed } from "./deployment-rules";
import { HttpError } from "./http";
import { senderName } from "./physical-email";
import { senderAddress } from "./email-senders";
import { sendSesEmail, SesError } from "./ses";
import { countClicks } from "./email-clicks";
import { dailyLimit, type EmailSend, type EmailSender } from "./email-automations-shared";

// The one door marketing emails leave through once shops send from their own domains: campaigns
// (lib/campaigns.ts) and automations (lib/email-automations.ts). Every email is written down in email_sends
// before it is handed to Amazon SES, and that table allows one row per person per email, so a retry, a
// double press or two servers at once can't send anyone a second copy. The database makes the last check as it
// writes the row (claim_marketing_email): still agreed, and no other marketing email from this shop in 24 hours. When SES gives no clear answer the
// row stays: missing one email is better than getting it twice.

export type Message = { subject: string; html: string; text: string };
export type Person = { id: string; email: string; unsubscribe_token: string };
/** "today": they have had an email from this shop in the last 24 hours. "unsubscribed" and "off": it must not go out at all. */
export type DeliveryResult = "sent" | "duplicate" | "failed" | "later" | "stop" | "today" | "unsubscribed" | "off";
type Purpose = Pick<EmailSend, "step_id" | "automation_id" | "enrolment_id"> | Pick<EmailSend, "campaign_id">;
type FileGrant = Pick<EmailSend, "file_product_id" | "file_token_hash" | "file_expires_at">;

/** Writes an email down just before it leaves, or says why it can't go. */
export async function claimEmail(id: string, shop: { storeId: string; storefrontId: string | null; senderId: string | null }, personId: string, purpose: Purpose, file?: FileGrant): Promise<{ result: "ok" | "duplicate" | "unsubscribed" | "off" | "today"; againAt: string | null }> {
  const { data, error } = await getSupabase().rpc("claim_marketing_email", {
    p_id: id, p_store_id: shop.storeId, p_storefront_id: shop.storefrontId, p_subscriber_id: personId, p_sender_id: shop.senderId,
    p_automation_id: "automation_id" in purpose ? purpose.automation_id : null, p_step_id: "step_id" in purpose ? purpose.step_id : null,
    p_enrolment_id: "enrolment_id" in purpose ? purpose.enrolment_id ?? null : null, p_campaign_id: "campaign_id" in purpose ? purpose.campaign_id : null,
    p_file_product_id: file?.file_product_id ?? null, p_file_token_hash: file?.file_token_hash ?? null, p_file_expires_at: file?.file_expires_at ?? null,
  });
  if (error?.code === "23505") return { result: "duplicate", againAt: null };
  const row = data?.[0];
  if (error || !row) throw new Error("Could not record the email");
  return { result: row.result, againAt: row.again_at };
}

const tagged = (subject: string) => {
  const deployment = getDeployment();
  return deployment.production ? subject : `[${deployment.env === "preview" ? "Preview" : "Dev"}] ${subject}`;
};
export const mayEmail = (email: string) => {
  const deployment = getDeployment();
  return deployment.production || emailAllowed(email, deployment.emailAllowlist);
};
const from = (sender: EmailSender) => `${senderName(sender.from_name)} <${senderAddress(sender)}>`;

export async function deliver(sender: EmailSender, person: Person, write: (sendId: string) => Message, purpose: Purpose, file?: FileGrant): Promise<{ result: DeliveryResult; againAt?: string | null }> {
  if (!mayEmail(person.email)) return { result: "failed" };
  const db = getSupabase(), id = randomUUID(), message = write(id);
  const claim = await claimEmail(id, { storeId: sender.store_id, storefrontId: sender.storefront_id, senderId: sender.id }, person.id, purpose, file);
  if (claim.result !== "ok") return { result: claim.result, againAt: claim.againAt };
  if ("step_id" in purpose) message.html = countClicks(message.html, id);
  const oneClick = new URL("/api/unsubscribe", getEnv().APP_URL);
  oneClick.searchParams.set("token", person.unsubscribe_token);
  oneClick.searchParams.set("e", id);
  try {
    const messageId = await sendSesEmail({
      from: from(sender), to: person.email, replyTo: sender.reply_to, ...message, subject: tagged(message.subject), tenant: sender.tenant, sendId: id,
      headers: { "List-Unsubscribe": `<${oneClick.toString()}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    });
    // Only from "sending": a bounce can be reported before this line runs.
    await db.from("email_sends").update({ status: "sent", message_id: messageId }).eq("id", id).eq("status", "sending");
    return { result: "sent" };
  } catch (failure) {
    if (!(failure instanceof SesError)) throw failure;
    if (failure.uncertain) { console.error("Marketing email: no clear answer", failure.code); return { result: "failed" }; }
    if (failure.recipientOnly) {
      await db.from("email_sends").update({ status: "failed" }).eq("id", id);
      return { result: "failed" };
    }
    // Refused before sending: forget the attempt, so the email can go out later.
    await db.from("email_sends").delete().eq("id", id);
    if (failure.throttled) return { result: "later" };
    console.error("Marketing email: sender refused", failure.code, failure.message.slice(0, 160));
    return { result: "stop" };
  }
}

/** Sends the owner one email exactly as a subscriber would get it, from the shop's own address. */
export async function deliverTest(sender: EmailSender, to: string, message: Message) {
  if (!mayEmail(to)) throw new HttpError(403, "Test emails outside production only go to addresses on the email allowlist.");
  try { await sendSesEmail({ from: from(sender), to, replyTo: sender.reply_to, ...message, subject: tagged(`[Test] ${message.subject}`), tenant: sender.tenant }); }
  catch (error) {
    if (!(error instanceof SesError)) throw error;
    console.error("Marketing test email", error.code, error.message.slice(0, 160));
    throw new HttpError(502, error.code === "MessageRejected" && /not verified/i.test(error.message)
      ? "Sending is still being approved for PodStore, so tests can only reach approved addresses for now."
      : "The test email couldn't be sent. Please try again in a minute.");
  }
}

/** How many more marketing emails a sender may send in this 24 hours. */
export async function allowanceLeft(sender: EmailSender) {
  const { count, error } = await getSupabase().from("email_sends").select("id", { count: "exact", head: true })
    .eq("sender_id", sender.id).gte("created_at", new Date(Date.now() - 86_400_000).toISOString());
  if (error) throw new Error("Could not read the sending limit");
  return Math.max(0, dailyLimit(sender.verified_at) - (count ?? 0));
}

/** The addresses this workspace must not market to: they bounced or were reported as spam. */
export async function suppressedEmails(storeId: string, emails: string[]) {
  const found = new Set<string>();
  for (let at = 0; at < emails.length; at += 200) {
    const { data, error } = await getSupabase().from("email_suppressions").select("email").eq("store_id", storeId).in("email", emails.slice(at, at + 200).map((e) => e.toLowerCase()));
    if (error) throw new HttpError(503, "Your subscribers could not be loaded.");
    for (const row of data ?? []) found.add(row.email);
  }
  return found;
}

/** Runs `work` on each item, a few at a time and never faster than `perSecond`, until it says stop or time is up. */
export async function paced<T>(items: T[], perSecond: number, deadline: number, work: (item: T) => Promise<boolean>) {
  let next = 0, going = true;
  const gap = 1000 / perSecond;
  let slot = Date.now();
  const lane = async () => {
    while (going && next < items.length && Date.now() < deadline) {
      const item = items[next++];
      const wait = Math.max(0, slot - Date.now());
      slot = Math.max(slot, Date.now()) + gap;
      if (wait) await new Promise((done) => setTimeout(done, wait));
      if (!(await work(item))) going = false;
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, Math.max(1, perSecond), items.length) }, lane));
}
