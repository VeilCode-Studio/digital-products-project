import { followShortLink } from "@/lib/follow-link";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Short links on a store's own domain: proxy.ts sends any word that isn't one of the store's pages here, so
 * PodStore's own pages (/pricing, /admin) can never answer on a merchant's address.
 */
export async function GET(req: Request, { params }: { params: Promise<{ link: string }> }) {
  return followShortLink(req, (await params).link);
}
