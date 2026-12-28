import "server-only";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { getEnv } from "./env";
import { listStorefronts } from "./storefronts";
import { publicSiteUrl } from "./site-domains";
import { publicProductUrl } from "./domains";
import { parseGoogleVerification, SeoSettingsError } from "./seo-settings";
import { STORE_UUID } from "./storefront-paths";
import { requireApp } from "./workspace-apps";
import { verifyWithGoogle } from "./google-merchant";
import { checkPinterestClaim, fetchPinterestTag, savePinterestCode } from "./pinterest";
import type { SearchConsoleSite } from "./search-console";

// What a merchant does in Channels (/admin/channels) to connect a store's website once: Google Search Console and
// Pinterest. The statuses are worked out in lib/ads-tracking.ts. Every step is for one of the workspace's own places,
// and nothing here publishes, sends or changes anything in the merchant's Google or Pinterest account beyond
// asking Google to look at the tag PodStore has just put on the page.

type Place = { id: string; kind: "storefront" | "store"; url: string; published: boolean; own: boolean };

/** One of the workspace's own storefronts or single-product stores. Anything else is "not found". */
async function ownPlace(storeId: string, value: unknown): Promise<Place> {
  const id = typeof value === "string" ? value : "";
  const platform = new URL(getEnv().APP_URL).host;
  const place = (kind: Place["kind"], url: string, published: boolean): Place => {
    const address = url.replace(/\/$/, "");
    return { id, kind, url: address, published, own: new URL(address).host !== platform };
  };
  if (STORE_UUID.test(id)) {
    const front = (await listStorefronts(storeId)).find((entry) => entry.id === id);
    if (front) return place("storefront", await publicSiteUrl(storeId, id), !!front.site_published);
  }
  if (/^[\w-]{1,100}$/.test(id)) {
    const { data, error } = await getSupabase().from("products").select("id,slug,kind,store_id,storefront_id,status")
      .eq("store_id", storeId).eq("id", id).eq("kind", "physical").is("storefront_id", null).is("deleted_at", null).maybeSingle();
    if (error) throw new HttpError(503, "That store couldn't be loaded. Please try again.");
    if (data) return place("store", await publicProductUrl(data), data.status === "published");
  }
  throw new HttpError(404, "That store wasn't found.");
}

async function saveConsole(storeId: string, place: string, change: Partial<Omit<SearchConsoleSite, "store_id" | "place">>) {
  const { error } = await getSupabase().from("search_console_sites")
    .upsert({ store_id: storeId, place, ...change, updated_at: new Date().toISOString() }, { onConflict: "store_id,place" });
  if (error) throw new HttpError(503, "That couldn't be saved. Please try again.");
}
const needsPublishing = (place: Place, who: string) => { if (!place.published) throw new HttpError(409, `Publish this store first, so ${who} can visit it.`); };

export async function channelAction(storeId: string, body: Record<string, unknown>): Promise<{ message: string }> {
  const place = await ownPlace(storeId, body.place);
  switch (body.action) {
    case "consoleVerify": {
      await requireApp(storeId, "google_merchant");
      needsPublishing(place, "Google");
      if (!place.own) throw new HttpError(409, "Connect the store's own domain first. Google won't verify part of a shared address this way.");
      await verifyWithGoogle(storeId, place.url, (code) => saveConsole(storeId, place.id, { code }));
      return { message: "Google verified your website." };
    }
    case "consoleCode": {
      let code: string;
      try { code = parseGoogleVerification(body.code); } catch (error) { throw new HttpError(400, error instanceof SeoSettingsError ? error.message : "Paste the HTML tag Google gave you."); }
      if (!code) throw new HttpError(400, "Paste the HTML tag Google gave you.");
      await saveConsole(storeId, place.id, { code });
      return { message: "Google's tag is on your store." };
    }
    case "consoleDone":
      needsPublishing(place, "Google");
      await saveConsole(storeId, place.id, { website: place.url, confirmed_at: new Date().toISOString() });
      return { message: "Search Console marked as connected." };
    case "consoleUndo":
      await saveConsole(storeId, place.id, { website: null, confirmed_at: null });
      return { message: "Marked as not connected." };
    case "pinterestTag": case "pinterestCode": case "pinterestCheck": {
      await requireApp(storeId, "pinterest");
      if (place.kind !== "storefront") throw new HttpError(400, "Pinterest websites are claimed for storefronts.");
      if (body.action === "pinterestCheck") {
        needsPublishing(place, "Pinterest");
        if (!(await checkPinterestClaim(storeId, place.id, place.url))) throw new HttpError(409, "Pinterest doesn't show this website as claimed yet. Finish the claim in Pinterest, wait a minute, then check again.");
        return { message: "Pinterest confirms your website is claimed." };
      }
      await savePinterestCode(storeId, place.id, body.action === "pinterestTag" ? await fetchPinterestTag(storeId) : body.code);
      return { message: "Pinterest's tag is on your storefront." };
    }
    default: throw new HttpError(400, "Unknown action.");
  }
}
