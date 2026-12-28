import "server-only";
import { adsTracking } from "./ads-tracking";
import { linkAddresses } from "./short-links";
import { findSender, senderAddress, senderReady, sendingDomain } from "./email-senders";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { STORE_UUID } from "./storefront-paths";
import { getEnv } from "./env";
import type { DomainEffect, StoreDomain } from "./domain-types";

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What this store has that changing its address touches. Only what's there is listed. */
export async function domainEffects(id: unknown, storeId: string): Promise<{ hostname: string; effects: DomainEffect[] }> {
  if (typeof id !== "string" || !STORE_UUID.test(id)) throw new HttpError(404, "Domain not found.");
  const { data } = await getSupabase().from("store_domains").select("*").eq("store_id", storeId).eq("id", id).maybeSingle();
  if (!data) throw new HttpError(404, "Domain not found.");
  const domain = data as StoreDomain;
  const { data: primary } = await (domain.product_id
    ? getSupabase().from("store_domains").select("*").eq("store_id", storeId).eq("product_id", domain.product_id).eq("role", "primary").maybeSingle()
    : getSupabase().from("store_domains").select("*").eq("store_id", storeId).eq("storefront_id", domain.storefront_id!).eq("role", "primary").maybeSingle());
  // The address being left: the store's domain, or its PodStore address when it is moving back to an old domain.
  const hostname = (primary as StoreDomain | null)?.hostname ?? new URL(getEnv().APP_URL).hostname;
  const place = domain.product_id ?? domain.storefront_id;
  const [addresses, links, affiliates, tracking, sender] = await Promise.all([
    linkAddresses(storeId), getSupabase().from("short_links").select("*").eq("store_id", storeId), getSupabase().from("affiliates").select("*").eq("store_id", storeId), adsTracking(storeId),
    findSender(storeId, domain.storefront_id ?? null),
  ]);
  if (links.error || affiliates.error) throw new HttpError(503, "Your links could not be loaded.");
  type Target = Parameters<typeof addresses.choiceFor>[0];
  const here = (link: Target) => addresses.choiceFor(link).base === `https://${hostname}`;
  const short = ((links.data ?? []) as Target[]).filter(here).length, creators = ((affiliates.data ?? []) as Target[]).filter(here).length;
  const channels = tracking.sites.find((site) => site.id === place)?.channels;
  const effects: DomainEffect[] = [];
  if (short) effects.push({ key: "links", title: count(short, "short link"), detail: "New copies use the new address. Ones you've shared still open, and keep their clicks and sales." });
  if (creators) effects.push({ key: "affiliates", title: count(creators, "affiliate link"), detail: "Links your affiliates have posted still open and still credit them." });
  if (channels?.google.claimedAt === hostname) effects.push(
    { key: "feed", title: "Google product links", detail: "Google picks up the new links the next time it reads your products, usually within a day." },
    { key: "google", title: "Google Merchant website claim", detail: "Google may pause your products until you claim the new address in Channels.", after: true });
  if (channels?.console.claimedAt === hostname) effects.push({ key: "console", title: "Search Console", detail: "Add the new address there, so you keep seeing the Google searches that bring shoppers.", after: true });
  if (channels?.pinterest.claimedAt === hostname) effects.push({ key: "pinterest", title: "Pinterest website claim", detail: "Claim the new address in Pinterest. Pins you've published still open.", after: true });
  if (senderReady(sender) && (sender.domain === sendingDomain(hostname))) effects.push({ key: "sender", title: `Emails from ${senderAddress(sender)}`, detail: "They keep sending from this address. Move the sender in Email senders when you're ready.", after: true });
  effects.push({ key: "bags", title: "Bags shoppers have open", detail: "A bag is kept per address, so a shopper partway through adding items starts again." });
  return { hostname, effects };
}
