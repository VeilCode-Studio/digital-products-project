import { apiError } from "@/lib/http";
import { restoreBag } from "@/lib/bag-reminders";

export const runtime = "nodejs";

/** The items for a bag reminder link (lib/bag-reminders.ts). Only product ids and quantities. */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const items = await restoreBag(url.searchParams.get("bag"), url.searchParams.get("store"));
    return Response.json({ items }, { headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  } catch (error) { return apiError(error); }
}
