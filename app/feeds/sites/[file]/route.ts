import { feedXml, storefrontFeed } from "@/lib/google-feed";
import { feedResponse } from "@/lib/google-feed-response";

// A storefront's Google Merchant Center feed at /feeds/sites/<storefront id>.xml (lib/google-feed.ts).
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const id = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.xml$/.exec((await params).file)?.[1];
  return feedResponse(id ? await storefrontFeed(id) : null, feedXml);
}
