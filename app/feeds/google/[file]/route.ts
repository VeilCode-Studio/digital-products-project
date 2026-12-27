import { feedXml, storefrontFeed } from "@/lib/google-feed";
import { feedResponse } from "@/lib/google-feed-response";

// The feed Merchant Center fetches for a storefront linked in the Google Merchant Center app, at
// /feeds/google/<storefront id>.xml. Barely cached, so "Fetch now" sends what the merchant just changed.
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const id = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.xml$/.exec((await params).file)?.[1];
  return feedResponse(id ? await storefrontFeed(id, "google_merchant") : null, feedXml, 60);
}
