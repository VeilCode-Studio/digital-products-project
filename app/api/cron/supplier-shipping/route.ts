import { timingSafeEqual } from "node:crypto";
import { refreshSupplierShipping } from "@/lib/supplier-costs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Once a day (vercel.json crons), apart from the daily job because CJ allows about one call a second. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return Response.json({ error: "CRON_SECRET is not set." }, { status: 503 });
  const given = Buffer.from(req.headers.get("authorization") ?? ""), expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const result = await refreshSupplierShipping();
    console.info("Supplier shipping refreshed", result);
    return Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Supplier shipping refresh failed", error instanceof Error ? error.message.slice(0, 200) : "");
    return Response.json({ error: "The refresh failed." }, { status: 500 });
  }
}
