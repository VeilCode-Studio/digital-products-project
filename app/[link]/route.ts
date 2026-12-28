import { followShortLink } from "@/lib/follow-link";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Short links on PodStore's address (lib/follow-link.ts): /lamp. Every other top-level route is matched
 * before this one, so only unclaimed single words reach here.
 */
export async function GET(req: Request, { params }: { params: Promise<{ link: string }> }) {
  return followShortLink(req, (await params).link);
}
