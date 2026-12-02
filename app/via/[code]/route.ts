import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import {
  affiliateDestination,
  findLiveAffiliate,
  normalizeCode,
} from "@/lib/affiliates";
import { appInstalled } from "@/lib/workspace-apps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

/**
 * Affiliate links (lib/affiliates.ts): /via/<code> sends the visitor on to the page the owner chose,
 * carrying the code so the landing page remembers the creator for 30 days. An unknown or paused code just goes to the home page,
 * and a workspace without the Affiliates app gets the visit without the credit.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const app = new URL(getEnv().APP_URL);
  const code = normalizeCode(decodeURIComponent((await params).code));
  let affiliate = null;
  let credited = false;
  try {
    affiliate = await findLiveAffiliate(code);
    credited = !!affiliate && (await appInstalled(affiliate.store_id, "affiliates"));
  } catch (error) { console.error("Affiliate lookup failed", error instanceof Error ? error.message.slice(0, 200) : ""); }
  if (!affiliate) return NextResponse.redirect(new URL("/", app), { status: 307, headers });
  let path = "/";
  try { path = await affiliateDestination(affiliate); } catch { /* the home page is a fine landing */ }
  // Without the Affiliates app the link still lands on the store, but nothing is credited.
  if (!credited) return NextResponse.redirect(new URL(path, app), { status: 307, headers });
  const params2 = new URLSearchParams({ utm_source: "affiliate", utm_medium: "referral", utm_campaign: affiliate.code, via: affiliate.code });
  const response = NextResponse.redirect(new URL(`${path}?${params2}`, app), { status: 307, headers });
  // The landing page (components/affiliate-capture.tsx) sets the cookie and counts the click, on
  // whichever domain the visitor ends up, including a store's own web address.
  return response;
}
