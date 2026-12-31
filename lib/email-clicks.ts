import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getEnv } from "./env";
import { getSupabase } from "./supabase";

// Whether an automation email was clicked. Its links go through /api/email-click, which notes the time of the
// first click on that one email and sends the reader straight on. Nothing about the reader or their device is
// kept. The address is signed, so the route can't be used to send people anywhere we didn't link to.

const sign = (sendId: string, url: string) =>
  createHmac("sha256", getEnv().SUPABASE_SERVICE_ROLE_KEY).update(`email-click:${sendId}:${url}`).digest("base64url");
const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const unescape = (value: string) => value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** The same email with its links counted. Unsubscribe links are left as they are: leaving is never tracked as interest. */
export function countClicks(html: string, sendId: string) {
  return html.replace(/href="(https?:\/\/[^"]+)"/g, (whole, raw: string) => {
    const target = unescape(raw);
    try { if (new URL(target).pathname === "/unsubscribe") return whole; } catch { return whole; }
    const link = new URL("/api/email-click", getEnv().APP_URL);
    link.searchParams.set("s", sendId); link.searchParams.set("u", target); link.searchParams.set("k", sign(sendId, target));
    return `href="${escape(link.toString())}"`;
  });
}

/** Where a counted link leads, or null when it isn't one of ours. */
export function clickTarget(params: URLSearchParams): { sendId: string; url: string } | null {
  const sendId = params.get("s") ?? "", url = params.get("u") ?? "", given = Buffer.from(params.get("k") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(sendId) || !/^https?:\/\//.test(url)) return null;
  const expected = Buffer.from(sign(sendId, url));
  return expected.length === given.length && timingSafeEqual(expected, given) ? { sendId, url } : null;
}

export async function recordClick(sendId: string) {
  const { error } = await getSupabase().from("email_sends").update({ clicked_at: new Date().toISOString() }).eq("id", sendId).is("clicked_at", null);
  if (error) console.error("Email click not saved", error.message?.slice(0, 160) ?? "");
}
