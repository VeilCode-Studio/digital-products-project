import { publishedSite } from "@/lib/store-sites";
import { siteDomain } from "@/lib/site-domains";
import { domainWord, siteDomainPath } from "@/lib/site-domain-rules";
import { storePath } from "@/lib/storefront-paths";
import { dependsOn, MISSING_HEADER, MISSING_PATH, missingValue, readsAsPage, siteRouteExists, siteShows, storeRouteExists, type Missing } from "@/lib/store-missing";
import type { NextRequest } from "next/server";
import { renewOwnerSession } from "@/lib/owner-session";
import { NextResponse } from "next/server";
import { domainsEnabled, productDomain, publicProductUrl } from "@/lib/domains";
import { OWN_PARAM, ownDeviceFromLink } from "@/lib/own-visits";
import { CARRIED, movedTo, type Moved } from "@/lib/domain-redirect";
import type { DomainRole } from "@/lib/domain-types";
import { domainPath, storefrontPath } from "@/lib/domain-rules";
import { getEnv } from "@/lib/env";
import { GOOGLE_FILE } from "@/lib/seo-settings";
import { shopperApps } from "@/lib/workspace-apps";
import { merchantVerifyCode } from "@/lib/google-merchant-verify";
import { searchConsoleCode } from "@/lib/search-console";
import { getSupabase } from "@/lib/supabase";
import { STORE_ID } from "@/lib/store-config";
import {
  featureForPath,
  PLATFORM_FEATURES,
} from "@/lib/platform-feature-definitions";
import { featureEnabled } from "@/lib/platform-features";
import {
  resolveStorefrontPreview,
  storefrontPreviewPathAvailable,
} from "@/lib/storefront-previews";

/** The product this address names in the storefront: undefined when it names none, null when there isn't one. */
async function productForPath(
  storefrontId: string,
  path: string,
) {
  const product = /^\/(s|p)\/([a-z0-9-]+)(?:\/|$)/.exec(path);
  if (!product) return undefined;
  const { data, error } = await getSupabase()
    .from("products")
    .select("id,store_id,status")
    .eq("storefront_id", storefrontId)
    .eq("slug", product[2])
    .eq("kind", product[1] === "s" ? "physical" : "digital")
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error("Could not verify storefront product");
  return data ?? null;
}

/** The store's own "page not found", with a 404 status (lib/store-missing.ts). */
function missingPage(request: NextRequest, headers: Headers, missing: Missing) {
  if (!readsAsPage(request.nextUrl.pathname)) return new NextResponse("Page not found", { status: 404 });
  headers.set(MISSING_HEADER, missingValue(missing));
  const url = request.nextUrl.clone();
  url.pathname = MISSING_PATH;
  return NextResponse.rewrite(url, { status: 404, request: { headers }, headers: { "Cache-Control": "private, no-store" } });
}

/** Whether a published storefront has the collection, page, product or gift cards this address names. */
async function siteHas(storeId: string, storefrontId: string | undefined, path: string, product?: { id: string; status: string } | null, saved?: unknown) {
  const wanted = dependsOn(path);
  if (!wanted) return true;
  // Gift cards also need their app, which the saved row alone doesn't tell.
  const site = saved && wanted.kind !== "gift-card" ? (saved as Parameters<typeof siteShows>[0]) : await publishedSite(storeId, storefrontId);
  return !!site && siteShows(site, path, product);
}

/** A custom domain's /favicon.ico, served by the brand icon route (lib/site-icons.ts). */
function favicon(request: NextRequest, brand: string) {
  const url = request.nextUrl.clone();
  url.pathname = `/api/site-icon/${brand}/latest/32`;
  return NextResponse.rewrite(url);
}

/**
 * A shopper arriving from a store's old address (moved, below): the link or affiliate they came through becomes a
 * cookie here, as it was there, so the sale is still credited. It isn't a new click, so nothing is counted.
 */
function arrived(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  if (request.method !== "GET" || !CARRIED.some(({ cookie }) => params.has(cookie))) return null;
  const url = request.nextUrl.clone();
  for (const { cookie } of CARRIED) url.searchParams.delete(cookie);
  const response = NextResponse.redirect(url, { status: 307, headers: { "Cache-Control": "no-store" } });
  for (const { cookie, value } of CARRIED) {
    const given = params.get(cookie) ?? "";
    if (value.test(given) && !request.cookies.has(cookie))
      response.cookies.set(cookie, given, { httpOnly: true, secure: url.protocol === "https:", sameSite: "lax", path: "/", maxAge: 30 * 86_400 });
  }
  return response;
}

/** The merchant opening their own store from the dashboard: this device's visits there aren't counted (lib/own-visits.ts). */
function openedByOwner(request: NextRequest) {
  if (request.method !== "GET" || !request.nextUrl.searchParams.has(OWN_PARAM)) return null;
  const url = request.nextUrl.clone();
  url.searchParams.delete(OWN_PARAM);
  const response = NextResponse.redirect(url, { status: 307, headers: { "Cache-Control": "no-store" } });
  const marker = ownDeviceFromLink(request.nextUrl.searchParams.get(OWN_PARAM), url.protocol === "https:");
  if (marker) response.cookies.set(marker);
  return response;
}

/**
 * A domain that isn't its store's address now: the same page there. Browsers must ask again each time (no-store),
 * so a merchant can go back to an old domain without anyone being sent round in circles. Null when it should
 * carry on and answer itself.
 */
async function moved(request: NextRequest, role: DomainRole, target: Moved) {
  const { pathname, searchParams, hostname } = request.nextUrl;
  if (role === "primary" || /^\/(api|admin)(\/|$)/.test(pathname)) return null;
  const url = await movedTo(target, pathname, searchParams);
  if (url === "here") return null;
  if (!url || url.hostname === hostname) return new NextResponse("Page not found", { status: 404 });
  for (const { cookie, value } of CARRIED) {
    const held = request.cookies.get(cookie)?.value;
    if (held && value.test(held) && !url.searchParams.has(cookie)) url.searchParams.set(cookie, held);
  }
  const forGood = role === "previous" && url.hostname !== new URL(getEnv().APP_URL).hostname;
  return NextResponse.redirect(url, { status: forGood ? 308 : 307, headers: { "Cache-Control": "no-store" } });
}

/** Keeps the owner signed in: renews the hour-long session before it runs out. Pages still check access themselves. */
export async function proxy(request: NextRequest) {
  const credited = arrived(request);
  if (credited) return credited;
  const opened = openedByOwner(request);
  if (opened) return opened;
  const gated = featureForPath(request.nextUrl.pathname);
  if (gated) {
    try {
      if (!(await featureEnabled(gated)))
        return new NextResponse(
          request.nextUrl.pathname.startsWith("/api/")
            ? JSON.stringify({
                error: `${PLATFORM_FEATURES[gated].title} is temporarily turned off by the platform owner.`,
                code: "FEATURE_DISABLED",
              })
            : `${PLATFORM_FEATURES[gated].title} is temporarily unavailable. Please return to the workspace.`,
          {
            status: 503,
            headers: {
              "Content-Type": request.nextUrl.pathname.startsWith("/api/")
                ? "application/json"
                : "text/plain; charset=utf-8",
              "Cache-Control": "private, no-store",
              "Retry-After": "5",
              "X-Robots-Tag": "noindex, nofollow",
              "Access-Control-Allow-Origin": "*",
            },
          },
        );
    } catch {
      return new NextResponse("Feature settings temporarily unavailable", {
        status: 503,
        headers: { "Cache-Control": "no-store", "Retry-After": "5" },
      });
    }
  }
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete("x-veilcode-storefront-id");
  requestHeaders.delete(MISSING_HEADER);
  const siteRoute = /^\/sites\/([0-9a-f-]{36})(\/.*)?$/.exec(
    request.nextUrl.pathname,
  );
  const platformHost = new URL(getEnv().APP_URL).hostname;
  const platformRequest = [
    platformHost,
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ].includes(request.nextUrl.hostname);
  if (
    platformRequest &&
    request.nextUrl.pathname.startsWith("/preview/storefront/")
  ) {
    const [token, ...path] = request.nextUrl.pathname
      .slice("/preview/storefront/".length)
      .split("/")
      .filter(Boolean);
    const securityHeaders = {
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
    };
    try {
      const grant = await resolveStorefrontPreview(token ?? "");
      if (!grant || !(await storefrontPreviewPathAvailable(grant, path)))
        return new NextResponse("Preview not found or expired", {
          status: 404,
          headers: securityHeaders,
        });
      const response = NextResponse.next({
        request: { headers: requestHeaders },
      });
      for (const [key, value] of Object.entries(securityHeaders))
        response.headers.set(key, value);
      return response;
    } catch {
      return new NextResponse("Preview temporarily unavailable", {
        status: 503,
        headers: securityHeaders,
      });
    }
  }
  // A single-product store's Google Search Console file, under its /s/<slug> address.
  const storeFile = platformRequest
    ? /^(?:\/shops\/([0-9a-f-]{36}))?\/s\/([a-z0-9-]+)\/(google[0-9a-z]{6,64}\.html)$/.exec(request.nextUrl.pathname)
    : null;
  if (storeFile) {
    const answer = await standaloneGoogleFile(storeFile[1] ?? STORE_ID, storeFile[2], storeFile[3]).catch(() => null);
    if (answer) return answer;
  }
  if (siteRoute && platformRequest) {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        siteRoute[1],
      )
    )
      return new NextResponse("Storefront not found", { status: 404 });
    const [{ data, error }, product] = await Promise.all([
      getSupabase().from("storefronts")
        .select("id,store_id,site_published,deleted_at")
        .eq("id", siteRoute[1])
        .maybeSingle(),
      productForPath(siteRoute[1], siteRoute[2] ?? ""),
    ]);
    if (error)
      return new NextResponse("Storefront temporarily unavailable", {
        status: 503,
      });
    const ownerProductPreview =
      request.nextUrl.searchParams.get("preview") === "1" &&
      /^\/(s|p)\/[a-z0-9-]+$/.test(siteRoute[2] ?? "");
    const receipt = siteRoute[2] === "/order";
    if (
      !data ||
      (!receipt &&
        (!!data.deleted_at || (!data.site_published && !ownerProductPreview)))
    )
      return new NextResponse("Storefront not found", { status: 404 });
    // publishedSite (custom domains) leaves out the settings of uninstalled apps; this raw row doesn't.
    if (GOOGLE_FILE.test(siteRoute[2]?.slice(1) ?? "")) {
      const googleFile = ((await shopperApps(data.store_id)).includes("seo") ? googleFileAnswer(siteRoute[2], data.site_published) : null)
        ?? googleFileAnswer(siteRoute[2], { googleVerification: await merchantVerifyCode(data.store_id, data.id).catch(() => null) })
        ?? googleFileAnswer(siteRoute[2], { googleVerification: await searchConsoleCode(data.store_id, data.id).catch(() => null) });
      if (googleFile) return googleFile;
    }
    requestHeaders.set("x-veilcode-storefront-id", data.id);
    const rest = siteRoute[2] ?? "";
    // The owner's preview of a draft is decided by the page, which knows who is asking.
    if (
      (product !== undefined && product?.store_id !== data.store_id) ||
      !siteRouteExists(rest, data.store_id) ||
      (data.site_published && !request.nextUrl.searchParams.has("preview") && !(await siteHas(data.store_id, data.id, rest, product, data.site_published)))
    )
      return missingPage(request, requestHeaders, { storeId: data.store_id });
    const destination = request.nextUrl.clone();
    destination.pathname = `/shops/${data.store_id}${siteRoute[2] ?? ""}`;
    return NextResponse.rewrite(destination, {
      request: { headers: requestHeaders },
    });
  }
  const oldProduct =
    /^\/(?:shops\/([0-9a-f-]{36})\/)?(s|p)\/([a-z0-9-]+)$/.exec(
      request.nextUrl.pathname,
    );
  if (
    platformRequest &&
    oldProduct &&
    !request.nextUrl.searchParams.has("preview")
  ) {
    const { data, error } = await getSupabase()
      .from("products")
      .select("id,storefront_id,status,kind")
      .eq("store_id", oldProduct[1] ?? STORE_ID)
      .eq("slug", oldProduct[3])
      .is("deleted_at", null)
      .maybeSingle();
    if (data?.storefront_id)
      return NextResponse.redirect(
        new URL(
          `/sites/${data.storefront_id}/${oldProduct[2]}/${oldProduct[3]}`,
          getEnv().APP_URL,
        ),
        307,
      );
    if (error) return new NextResponse("Store temporarily unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
    if (data?.status !== "published" || (data.kind === "physical" ? "s" : "p") !== oldProduct[2])
      return missingPage(request, requestHeaders, { storeId: oldProduct[1] ?? STORE_ID });
  }
  // The rest of a workspace's addresses on PodStore: /shops/<id>/…, and pages under a single-product store.
  if (platformRequest) {
    const { pathname } = request.nextUrl;
    const under = /^(?:\/shops\/([0-9a-f-]{36}))?\/s\/([a-z0-9-]+)(\/.+)$/.exec(pathname);
    if (under && !storeRouteExists(under[3])) return missingPage(request, requestHeaders, { storeId: under[1] ?? STORE_ID, slug: under[2] });
    const shop = /^\/shops\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})(\/.*)?$/i.exec(pathname);
    if (shop && !under && (!siteRouteExists(shop[2] ?? "", shop[1]) || (dependsOn(shop[2] ?? "") && dependsOn(shop[2]!)!.kind !== "product" && !(await siteHas(shop[1], undefined, shop[2]!)))))
      return missingPage(request, requestHeaders, { storeId: shop[1] });
  }
  if (domainsEnabled()) {
    const host = request.nextUrl.hostname;
    const platform = new URL(getEnv().APP_URL).hostname;
    const deploymentHosts = [
      process.env.VERCEL_URL,
      process.env.VERCEL_BRANCH_URL,
      process.env.VERCEL_PROJECT_PRODUCTION_URL,
    ];
    if (host !== platform && !deploymentHosts.includes(host)) {
      // Each domain answers its own robots.txt and sitemap (app/robots.ts, app/sitemap.ts read the host).
      if (request.nextUrl.pathname === "/robots.txt" || request.nextUrl.pathname === "/sitemap.xml")
        return NextResponse.next();
      try {
        const wholeStore = await siteDomain(host);
        if (wholeStore) {
          const path = request.nextUrl.pathname,
            base = `/shops/${wholeStore.storeId}`;
          // Browsers ask a domain for /favicon.ico by themselves: answer with the brand's icon, not PodStore's.
          if (path === "/favicon.ico")
            return favicon(request, `site/${wholeStore.storefrontId}`);
          if (GOOGLE_FILE.test(path.slice(1))) {
            const answer = googleFileAnswer(path, await publishedSite(wholeStore.storeId, wholeStore.storefrontId).catch(() => null))
              ?? googleFileAnswer(path, { googleVerification: await merchantVerifyCode(wholeStore.storeId, wholeStore.storefrontId).catch(() => null) })
              ?? googleFileAnswer(path, { googleVerification: await searchConsoleCode(wholeStore.storeId, wholeStore.storefrontId).catch(() => null) });
            if (answer) return answer;
          }
          const elsewhere = await moved(request, wholeStore.role, wholeStore);
          if (elsewhere) return elsewhere;
          requestHeaders.set(
            "x-veilcode-storefront-id",
            wholeStore.storefrontId,
          );
          const [product, exists] = await Promise.all([
            productForPath(wholeStore.storefrontId, path),
            // Read alongside, so a page that is there isn't held up.
            dependsOn(path) ? publishedSite(wholeStore.storeId, wholeStore.storefrontId) : null,
          ]);
          if (
            (product !== undefined && product?.store_id !== wholeStore.storeId) ||
            (exists && !siteShows(exists, path, product))
          )
            return missingPage(request, requestHeaders, { storeId: wholeStore.storeId });
          const sitePrefix = `/sites/${wholeStore.storefrontId}`;
          if (path === sitePrefix || path.startsWith(sitePrefix + "/")) {
            const url = request.nextUrl.clone();
            url.pathname = path.slice(sitePrefix.length) || "/";
            return NextResponse.redirect(url, 308);
          }
          if (path.startsWith("/admin"))
            return NextResponse.redirect(new URL(path, getEnv().APP_URL));
          if (path === base || path.startsWith(base + "/")) {
            const url = request.nextUrl.clone();
            url.pathname = path.slice(base.length) || "/";
            return NextResponse.redirect(url, 308);
          }
          const destination = siteDomainPath(path, wholeStore.storeId) ?? domainWord(path);
          if (!destination)
            return missingPage(request, requestHeaders, { storeId: wholeStore.storeId });
          if (destination !== path) {
            const url = request.nextUrl.clone();
            url.pathname = destination;
            return NextResponse.rewrite(url, {
              request: { headers: requestHeaders },
            });
          }
          return NextResponse.next({ request: { headers: requestHeaders } });
        }
        const own = await productDomain(host);
        if (!own)
          return new NextResponse("Store not found", { status: 404 });
        const { product } = own;
        const path = request.nextUrl.pathname;
        if (path === "/favicon.ico")
          return favicon(
            request,
            product.kind === "physical" && !product.storefront_id
              ? `store/${product.id}`
              : `shop/${product.store_id}`,
          );
        if (
          GOOGLE_FILE.test(path.slice(1)) &&
          product.kind === "physical" &&
          !product.storefront_id
        ) {
          const answer = await standaloneFileAnswer(path, product.store_id, product.id, product.page);
          if (answer) return answer;
        }
        if (path.startsWith("/admin"))
          return NextResponse.redirect(new URL("/admin", getEnv().APP_URL));
        const elsewhere = await moved(request, own.role, { product });
        if (elsewhere) return elsewhere;
        const base = storefrontPath(product);
        // Related products belong to their own platform/custom address.
        if (
          /^\/(?:shops\/[0-9a-f-]{36}\/)?(p|s)\/[a-z0-9-]+(?:\/|$)/.test(
            path,
          ) &&
          path !== base &&
          !path.startsWith(`${base}/`)
        ) {
          const target = new URL(
            path + request.nextUrl.search,
            getEnv().APP_URL,
          );
          return NextResponse.redirect(target);
        }
        const namespace = storePath(product.store_id);
        if (
          namespace &&
          [
            "/thank-you",
            "/privacy",
            "/terms",
            "/refunds",
            "/support",
            "/data-deletion",
          ].some((suffix) => path === namespace + suffix)
        ) {
          const url = request.nextUrl.clone();
          url.pathname = path.slice(namespace.length);
          return NextResponse.redirect(url, 308);
        }
        const destination = domainPath(path, product) ?? domainWord(path);
        if (!destination)
          return missingPage(request, requestHeaders, { storeId: product.store_id, ...(product.kind === "physical" && !product.storefront_id ? { slug: product.slug } : {}) });
        // Remove the internal product prefix from links in the existing storefront components.
        if (path === base || path.startsWith(`${base}/`)) {
          const url = request.nextUrl.clone();
          url.pathname = path.slice(base.length) || "/";
          return NextResponse.redirect(url, 308);
        }
        if (destination !== path) {
          const url = request.nextUrl.clone();
          url.pathname = destination;
          return NextResponse.rewrite(url);
        }
        return NextResponse.next();
      } catch {
        return new NextResponse("Store temporarily unavailable", {
          status: 503,
          headers: { "Cache-Control": "no-store" },
        });
      }
    }
    // Old platform product links resolve to the primary domain. Draft previews always stay here.
    const match = /^\/(?:shops\/([0-9a-f-]{36})\/)?(s|p)\/([a-z0-9-]+)$/.exec(
      request.nextUrl.pathname,
    );
    if (
      match &&
      !request.nextUrl.searchParams.has("preview") &&
      !(match[1] && (await publishedSite(match[1])))
    ) {
      const { data } = await getSupabase()
        .from("products")
        .select("*")
        .eq("store_id", match[1] ?? STORE_ID)
        .eq("slug", match[3])
        .eq("status", "published")
        .maybeSingle();
      if (data && (data.kind === "physical" ? "s" : "p") === match[2]) {
        if (data.storefront_id)
          return NextResponse.redirect(
            new URL(
              `/sites/${data.storefront_id}/${match[2]}/${match[3]}`,
              getEnv().APP_URL,
            ),
            307,
          );
        const target = new URL(await publicProductUrl(data));
        if (target.hostname !== platform) {
          target.search = request.nextUrl.search;
          return NextResponse.redirect(target, 307);
        }
      }
    }
  }
  const response = request.cookies.has("veilcode_owner_refresh")
    ? await renewOwnerSession(request, requestHeaders)
    : NextResponse.next({ request: { headers: requestHeaders } });
  if (request.nextUrl.pathname.startsWith("/preview/storefront/")) {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return response;
}

/** A single-product store's file: saved in its editor (while Search & SEO is installed) or in Channels. */
async function standaloneFileAnswer(path: string, storeId: string, productId: string, page: unknown) {
  return ((await shopperApps(storeId)).includes("seo") ? googleFileAnswer(path, page) : null)
    ?? googleFileAnswer(path, { googleVerification: await searchConsoleCode(storeId, productId).catch(() => null) });
}

/** The file for a published single-product store, under its /s/<slug> address. */
async function standaloneGoogleFile(storeId: string, slug: string, name: string) {
  const { data } = await getSupabase()
    .from("products")
    .select("id,store_id,page")
    .eq("store_id", storeId)
    .eq("slug", slug)
    .eq("kind", "physical")
    .eq("status", "published")
    .is("storefront_id", null)
    .is("deleted_at", null)
    .maybeSingle();
  return data ? standaloneFileAnswer(`/${name}`, data.store_id, data.id, data.page) : null;
}

/**
 * Google Search Console's HTML-file check: the file the owner saved in the studio, at the root of
 * the storefront's or single-product store's address, with the one line Google expects. Null for any other path.
 */
function googleFileAnswer(path: string | undefined, site: unknown) {
  const name = path?.slice(1) ?? "";
  if (!GOOGLE_FILE.test(name)) return null;
  const saved = site && typeof site === "object" ? (site as { googleVerification?: unknown }).googleVerification : null;
  if (saved !== name) return null;
  return new NextResponse(`google-site-verification: ${name}`, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" },
  });
}

export const config = {
  matcher: [
    {
      source:
        "/((?!_next/static|_next/image|brand/|product-photos/|icon.svg|apple-icon.png).*)",
    },
  ],
};
