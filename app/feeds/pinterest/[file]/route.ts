import { feedXml, storefrontFeed } from "@/lib/google-feed";
import { feedResponse } from "@/lib/google-feed-response";

// A storefront's Pinterest catalogue feed at /feeds/pinterest/<storefront id>.xml, with the Pinterest app.
// Pinterest reads Google-format RSS, so this is the same file as the Merchant Center feed: one item per
// active variant, the variant id as the stable item id (the same id the tag and Conversions API send).
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const id = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.xml$/.exec((await params).file)?.[1];
  return feedResponse(id ? await storefrontFeed(id, "pinterest") : null, feedXml);
}
