import { feedXml, standaloneFeed } from "@/lib/google-feed";
import { feedResponse } from "@/lib/google-feed-response";

// A single-product store's Pinterest catalogue feed at /feeds/pinterest/stores/<product id>.xml, with the
// Pinterest app: the same Google-format file as its Merchant Center feed (lib/google-feed.ts).
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const id = /^([a-z0-9][a-z0-9-]{0,99})\.xml$/.exec((await params).file)?.[1];
  return feedResponse(id ? await standaloneFeed(id, "pinterest") : null, feedXml);
}
