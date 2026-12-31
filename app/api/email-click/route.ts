import { clickTarget, recordClick } from "@/lib/email-clicks";
import { getEnv } from "@/lib/env";
import { isBot } from "@/lib/visitor";

export const runtime = "nodejs";

/** A link in an automation email (lib/email-clicks.ts). Always sends the reader on, even when noting the click fails. */
export async function GET(req: Request) {
  const target = clickTarget(new URL(req.url).searchParams);
  if (!target) return new Response(null, { status: 303, headers: { Location: getEnv().APP_URL, "Cache-Control": "no-store" } });
  // Link previews and scanners that say who they are aren't readers.
  if (req.method === "GET" && !isBot(req.headers.get("user-agent"))) await recordClick(target.sendId).catch(() => {});
  return new Response(null, { status: 303, headers: { Location: target.url, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" } });
}
