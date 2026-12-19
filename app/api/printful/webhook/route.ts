import { handlePrintfulWebhook } from "@/lib/printful";

export const runtime = "nodejs";
export const maxDuration = 30;
const STORE = /^[0-9a-f-]{36}$/;

/** Printful's order and shipment events for one workspace (?store=), signed with that connection's secret. */
export async function POST(req: Request) {
  const store = new URL(req.url).searchParams.get("store") ?? "";
  if (!STORE.test(store)) return new Response("Unknown store", { status: 404 });
  const raw = await req.text();
  if (raw.length > 200_000) return new Response("Too large", { status: 413 });
  const ok = await handlePrintfulWebhook(store, raw, req.headers.get("x-pf-webhook-signature")).catch(() => null);
  if (ok === null) return new Response("Try again", { status: 503 });
  return ok ? new Response("ok") : new Response("Invalid signature", { status: 401 });
}
