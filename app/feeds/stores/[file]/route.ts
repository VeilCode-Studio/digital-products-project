import { feedXml, standaloneFeed } from "@/lib/google-feed";
import { feedResponse } from "@/lib/google-feed-response";

// A single-product store's Google Merchant Center feed at /feeds/stores/<product id>.xml (lib/google-feed.ts).
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const id = /^([a-z0-9][a-z0-9-]{0,99})\.xml$/.exec((await params).file)?.[1];
  return feedResponse(id ? await standaloneFeed(id) : null, feedXml);
}
