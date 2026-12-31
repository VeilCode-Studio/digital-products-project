import type { Metadata } from "next";
import { Suspense } from "react";
import { headers } from "next/headers";
import { getEnv } from "@/lib/env";
import { domainProduct } from "@/lib/domains";
import { getStore } from "@/lib/catalog";
import { storeOnline } from "@/lib/store-availability";
import { StoreUnavailable } from "@/components/store-unavailable";
import { notFound } from "next/navigation";
import { siteBaseForRequest } from "@/lib/site-domains";
import { STORE_UUID } from "@/lib/storefront-paths";
import { iconMetadata, shopIconSource, siteIconSource } from "@/lib/site-icons";
import {
  requestedStorefrontId,
  requestedPublishedSite,
  requestSiteProducts as siteProducts,
} from "@/lib/storefront-request";
import { SiteFrame } from "@/components/catalog/site-view";
import { siteVariables, type StoreSite, type SiteProduct } from "@/lib/store-site";
import { publicSiteMediaUrls } from "@/lib/site-media";
import { StoreCartProvider } from "@/components/catalog/store-cart";
import { storeFontVariables } from "@/app/s/[slug]/fonts";
import { shopperApps } from "@/lib/workspace-apps";
import { livePopupsFor } from "@/lib/popups";
import { liveSale, runningSale } from "@/lib/sales";
import type { Sale } from "@/lib/sales-shared";
import { hasBagCodes } from "@/lib/bag-codes";
import { StorefrontPopups } from "@/components/storefront-popups";
import Script from "next/script";
import { pinterestForStorefront } from "@/lib/pinterest";
import { pinterestTagLoader } from "@/lib/pinterest-tag";
import { metaPixelLoader, pixelLoader } from "@/lib/tiktok-pixel";
import { siteAdPlatforms, storefrontPixels } from "@/lib/storefront-pixels";
import { pixelGate, StoreVisitor } from "@/components/storefront/store-visitor";
import { FrameVisitor } from "@/components/storefront/visitor-client";
import { ownPages } from "@/lib/own-pages";
import { deliveryOptions } from "@/lib/shipping-countries";
import "@/components/catalog/catalog-site.css";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ storeId: string }>;
}): Promise<Metadata> {
  const { storeId } = await params;
  if (!STORE_UUID.test(storeId)) notFound();
  const [store, online] = await Promise.all([getStore(storeId).catch(() => null), storeOnline(storeId)]);
  if (!store) notFound();
  if (!online)
    return { title: { absolute: `${store.name} is unavailable` }, robots: { index: false, follow: false } };
  const site = await requestedPublishedSite(storeId);
  const storefrontId = site?.id ?? (await requestedStorefrontId());
  // The Pinterest app: the code Pinterest checks to confirm the merchant owns this storefront's address.
  const pinterest = site && storefrontId ? await pinterestForStorefront(storeId, storefrontId).catch(() => null) : null;
  return {
    ...(pinterest?.verifyCode ? { other: { "p:domain_verify": pinterest.verifyCode } } : {}),
    title: {
      default: site?.name ?? store.name,
      template: `%s | ${site?.name ?? store.name}`,
    },
    description: site?.description || store.tagline || `Shop ${store.name}.`,
    openGraph: { siteName: site?.name ?? store.name, type: "website" },
    // The brand's own tab icon, never PodStore's; a workspace without a storefront gets its monogram.
    icons: site && storefrontId
      ? iconMetadata("site", storefrontId, siteIconSource(site))
      : iconMetadata("shop", storeId, shopIconSource(store.name)),
  };
}
export default async function ShopLayout({
  params,
  children,
}: {
  params: Promise<{ storeId: string }>;
  children: React.ReactNode;
}) {
  const { storeId } = await params;
  if (!STORE_UUID.test(storeId)) notFound();
  if (!(await storeOnline(storeId))) return <StoreUnavailable name={(await getStore(storeId).catch(() => null))?.name} />;
  const site = await requestedPublishedSite(storeId).catch(() => null);
  if (!site) return children;
  const host = (await headers()).get("host")?.split(":")[0];
  if (
    host &&
    host !== new URL(getEnv().APP_URL).hostname &&
    (await domainProduct(host))
  )
    return children;
  const baseForShop = siteBaseForRequest(storeId);
  const account = deliveryOptions((await getStore(storeId).catch(() => null))?.shipping_settings);
  const [base, products, pinterest, pixels, sale, codes, apps, own] = await Promise.all([
    baseForShop,
    baseForShop.then((base) => siteProducts(storeId, true, base)),
    site.id ? pinterestForStorefront(storeId, site.id).catch(() => null) : null,
    site.id && site.checkoutEnabled !== false ? storefrontPixels(storeId, site.id) : null,
    site.id && site.checkoutEnabled !== false ? runningSale(storeId, site.id) : null,
    site.id && site.checkoutEnabled !== false ? hasBagCodes(storeId, site.id).catch(() => false) : false,
    shopperApps(storeId),
    ownPages(storeId),
  ]);
  const delivery = account.quoted || !products.some((product) => product.quoted) ? account : { ...account, quoted: true };
  const place = { storeId, storefrontId: site.id ?? null }, gate = await pixelGate(place);
  const pinTag = pinterest?.tagId && site.checkoutEnabled !== false ? pinterestTagLoader(pinterest.tagId, gate) : "";
  const ads = siteAdPlatforms({ pixels, products, pinterestTag: !!pinTag });
  return (
    // The look's variables sit above the bag and saved-items drawers too, which render outside the frame.
    <div className={`catalog-root ${storeFontVariables}`} style={siteVariables(site.look) as React.CSSProperties}>
      <StoreCartProvider
        key={site.id ?? storeId}
        storeId={storeId}
        storefrontId={site.id}
        base={base}
        products={products}
        demo={site.checkoutEnabled === false}
        offer={site.bagOffer}
        freeShipping={site.freeShipping}
        delivery={delivery}
        codes={codes || !!sale}
      >
        <SiteFrame site={site} base={base} products={products} mediaUrls={publicSiteMediaUrls(site)} sale={liveSale(sale, apps)}>
          {children}
        </SiteFrame>
        <FrameVisitor ownPages={own}>
          {pinTag && <Script id="pinterest-tag" strategy="afterInteractive">{pinTag}</Script>}
          {pixels?.tiktokPixelId && <Script id="tiktok-pixel" strategy="afterInteractive">{pixelLoader(pixels.tiktokPixelId, gate)}</Script>}
          {pixels?.metaPixelId && <Script id="meta-pixel" strategy="afterInteractive">{metaPixelLoader(pixels.metaPixelId, gate)}</Script>}
          <StoreVisitor {...place} name={site.name} ads={ads} privacyHref={`${base}/privacy`} />
        </FrameVisitor>
        <Suspense fallback={null}><ShopPopups storeId={storeId} site={site} base={base} products={products} sale={sale} /></Suspense>
      </StoreCartProvider>
    </div>
  );
}

async function ShopPopups({ storeId, site, base, products, sale }: { storeId: string; site: StoreSite; base: string; products: SiteProduct[]; sale: Sale | null }) {
  if (!(await shopperApps(storeId)).includes("popups")) return null;
  const popups = await livePopupsFor(storeId, site, base, products, sale);
  return popups.length > 0
    ? <StorefrontPopups popups={popups} storeId={storeId} storefrontId={site.id ?? null} base={base} />
    : null;
}
