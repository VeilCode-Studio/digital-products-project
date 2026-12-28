import "server-only";
import { after, NextResponse } from "next/server";
import { affiliateParams, findAffiliateByCode, normalizeCode } from "./affiliates";
import { getEnv } from "./env";
import { landingUrl, linkHost, onPlatform, ownStoreUrl, type LinkHost } from "./link-destinations";
import { linkNotFound } from "./link-not-found";
import { clickContext, findLink, LINK_COOKIE, LINK_COOKIE_DAYS, linkTag, recordClick, SLUG_PATTERN, trackedUrl } from "./short-links";
import { appInstalled } from "./workspace-apps";

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
const go = (url: string | URL) => NextResponse.redirect(url, { status: 307, headers });
const word = (value: string) => { try { return decodeURIComponent(value).trim(); } catch { return ""; } };
const quietly = async <T,>(work: Promise<T>, what: string) => work.catch((error: unknown) => {
  console.error(`${what} failed`, error instanceof Error ? error.message.slice(0, 200) : "");
  return null;
});
/** A word nobody has made a link for: the store it was typed on, or a plain page on PodStore's address. */
const unknown = (host: LinkHost | null) => (host ? go(host.home) : linkNotFound());

/**
 * Follows a short link. It answers on PodStore's address and on every domain of the workspace that made it.
 * The visit is counted, and the cookie that credits its sale is set, on the address where checkout happens.
 */
export async function followShortLink(req: Request, value: string) {
  const slug = word(value).toLowerCase();
  // Files and odd paths (favicon requests, scanners) get a plain 404 rather than a redirect.
  if (slug.length > 32 || !SLUG_PATTERN.test(slug)) return new Response("Not found", { status: 404, headers });
  const app = new URL(getEnv().APP_URL), here = req.headers.get("host") ?? new URL(req.url).host;
  // A separate short domain hands over to PodStore's address.
  const short = process.env.SHORT_LINK_BASE_URL;
  if (short && here !== app.host && new URL(short).host === here) return go(new URL(`/${slug}`, app));

  const host = await quietly(linkHost(req), "Link host lookup");
  const link = await quietly(findLink(slug, host?.storeId), "Short link lookup");
  if (!link) return unknown(host);
  if (!link.active) return go(await ownStoreUrl(link.store_id, link));

  const landing = await landingUrl(link.store_id, link);
  // The store sells on another address: open the link there, so its cookie lands where checkout reads it.
  const elsewhere = new URL(landing).hostname !== here.split(":")[0].toLowerCase();
  if (elsewhere && (link.on_platform || !onPlatform(landing))) return go(new URL(`/${slug}`, landing));

  const page = trackedUrl(link, landing);
  // This word is only the store's on its own domain, but it sells on PodStore's address now: the credit travels with the visitor (proxy.ts).
  if (elsewhere) page.searchParams.set(LINK_COOKIE, linkTag(link));
  const response = go(page);
  response.cookies.set(LINK_COOKIE, linkTag(link), { httpOnly: true, secure: landing.startsWith("https:"), sameSite: "lax", path: "/", maxAge: LINK_COOKIE_DAYS * 86_400 });
  const context = clickContext(req.headers);
  if (!context.bot) after(() => recordClick(link.id, context));
  return response;
}

/**
 * Follows an affiliate link, /via/<code>, to the page the owner chose. The code travels with the visitor, and
 * the landing page (components/affiliate-capture.tsx) sets the cookie and counts the visit on that address.
 * A paused creator, or a workspace without the Affiliates app, still gets the visit, without the credit.
 */
export async function followAffiliateLink(req: Request, value: string) {
  const host = await quietly(linkHost(req), "Link host lookup");
  const affiliate = await quietly(findAffiliateByCode(normalizeCode(word(value))), "Affiliate lookup");
  // Another merchant's code on this store's domain is no link of theirs.
  if (!affiliate || (host && host.storeId !== affiliate.store_id)) return unknown(host);
  if (!affiliate.active) return go(await ownStoreUrl(affiliate.store_id, affiliate));
  const landing = new URL(await landingUrl(affiliate.store_id, affiliate));
  if (await quietly(appInstalled(affiliate.store_id, "affiliates"), "Affiliates app lookup")) affiliateParams(affiliate, landing);
  return go(landing);
}
