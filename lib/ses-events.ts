import "server-only";
import { createVerify } from "node:crypto";
import { getSupabase } from "./supabase";
import { sesConfig, sesSettingsProblem } from "./ses";
import { guardReputation } from "./email-senders";
import type { EmailSend } from "./email-automations-shared";

// Bounces and complaints from Amazon SES, delivered by SNS to /api/webhooks/ses. A permanent bounce or a spam
// report stops every marketing email from that workspace to that address, and too many of them pause the shop.

export type SnsMessage = {
  Type: string; MessageId: string; TopicArn: string; Message: string; Timestamp: string; Subject?: string; Token?: string;
  SubscribeURL?: string; SignatureVersion: string; Signature: string; SigningCertURL: string;
};
const certificates = new Map<string, string>();
const awsUrl = (raw: string | undefined, region: string) => {
  try { const url = new URL(raw ?? ""); return url.protocol === "https:" && url.hostname === `sns.${region}.amazonaws.com` && !url.port && !url.username ? url : null; }
  catch { return null; }
};

/** Whether a message really came from our own SNS topic. */
export async function verifySns(message: SnsMessage): Promise<boolean> {
  const config = sesConfig();
  if (!config) { console.warn("Amazon SES event refused:", sesSettingsProblem()); return false; }
  if (message.TopicArn !== config.topicArn) { console.warn("Amazon SES event refused: it is from a topic other than SES_EVENTS_TOPIC_ARN"); return false; }
  if (!["1", "2"].includes(message.SignatureVersion)) return false;
  const cert = awsUrl(message.SigningCertURL, config.region);
  if (!cert || !/^\/SimpleNotificationService-[A-Za-z0-9]+\.pem$/.test(cert.pathname) || cert.search) return false;
  const keys = message.Type === "Notification" ? ["Message", "MessageId", "Subject", "Timestamp", "TopicArn", "Type"] as const
    : ["Message", "MessageId", "SubscribeURL", "Timestamp", "Token", "TopicArn", "Type"] as const;
  const signed = keys.filter((key) => message[key] !== undefined).map((key) => `${key}\n${message[key]}\n`).join("");
  let pem = certificates.get(cert.href);
  if (!pem) {
    const response = await fetch(cert, { redirect: "error", signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("Could not read the signing certificate");
    pem = await response.text();
    certificates.set(cert.href, pem);
  }
  try { return createVerify(message.SignatureVersion === "2" ? "RSA-SHA256" : "RSA-SHA1").update(signed, "utf8").verify(pem, message.Signature, "base64"); }
  catch { return false; }
}

/** Answers SNS's one-time question whether this address wants the topic's messages. */
export async function confirmSubscription(message: SnsMessage) {
  const url = awsUrl(message.SubscribeURL, sesConfig()!.region);
  if (!url) return false;
  return (await fetch(url, { redirect: "error", signal: AbortSignal.timeout(8000) })).ok;
}

type SesEvent = { eventType?: string; mail?: { tags?: Record<string, string[]> }; bounce?: { bounceType?: string; bounceSubType?: string } };

export async function handleSesEvent(event: SesEvent) {
  const id = event.mail?.tags?.send_id?.[0];
  const bounced = event.eventType === "Bounce" && event.bounce?.bounceType === "Permanent", complained = event.eventType === "Complaint";
  if (!id || !/^[0-9a-f-]{36}$/.test(id) || (!bounced && !complained)) return;
  const db = getSupabase();
  const { data, error } = await db.from("email_sends").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error("Could not read the email");
  // Unknown: a test email, one deleted with its shop, or one sent from another environment.
  const send = data as EmailSend | null;
  if (!send) return;
  // Already on a block list: Amazon never tried it, and it doesn't count against anyone.
  const blocked = bounced && /Suppress/i.test(event.bounce?.bounceSubType ?? "");
  const reason = complained ? "complained" as const : "bounced" as const;
  const marked = await db.from("email_sends").update({ status: blocked ? "failed" : reason }).eq("id", send.id);
  if (marked.error) throw new Error("Could not record the event");
  if (send.subscriber_id) {
    const { data: person } = await db.from("subscribers").select("id, email").eq("id", send.subscriber_id).maybeSingle();
    if (person) {
      const now = new Date().toISOString();
      const results = await Promise.all([
        db.from("email_suppressions").upsert({ store_id: send.store_id, email: person.email.toLowerCase(), reason }, { onConflict: "store_id,email" }),
        db.from("email_enrolments").update({ status: "stopped", stop_reason: reason, claimed_until: null }).eq("subscriber_id", person.id).eq("status", "active"),
        // Pressing "spam" is asking to be left alone.
        ...(complained ? [db.from("subscribers").update({ marketing_consent: false, unsubscribed_at: now, updated_at: now }).eq("id", person.id)] : []),
      ]);
      if (results.some((result) => result.error)) throw new Error("Could not stop emails to an address");
    }
  }
  if (send.sender_id && !blocked) await guardReputation(send.sender_id);
}
