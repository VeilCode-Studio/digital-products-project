import { redirect } from "next/navigation";
import { parseTrackingQuery, trackingHref } from "@/lib/ads-tracking-query";

/** Ads tracking became Channels; its old address, filters included, still opens the same list. */
export default async function TrackingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(trackingHref("/admin/channels", parseTrackingQuery(await searchParams)));
}
