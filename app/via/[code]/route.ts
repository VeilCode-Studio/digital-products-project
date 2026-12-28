import { followAffiliateLink } from "@/lib/follow-link";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Affiliate links (lib/follow-link.ts), on PodStore's address and on a store's own domain. */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  return followAffiliateLink(req, (await params).code);
}
