import type { feedXml as FeedXml } from "./google-feed";

type Feed = Parameters<typeof FeedXml>[0];

/** A feed as XML, or not found. Google re-reads feeds on its own schedule, so an hour's caching is fine. */
export function feedResponse(feed: Feed | null, toXml: typeof FeedXml, cacheSeconds = 3600) {
  if (!feed) return new Response("Feed not found", { status: 404 });
  return new Response(toXml(feed), {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": `public, max-age=0, s-maxage=${cacheSeconds}`,
      "X-Robots-Tag": "noindex",
    },
  });
}
