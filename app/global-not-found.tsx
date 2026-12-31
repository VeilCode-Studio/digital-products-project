import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { cache } from "react";
import { SiteMissing } from "@/components/catalog/site-missing";
import { StoreFrame } from "@/components/storefront/store-frame";
import { StoreUnavailable } from "@/components/store-unavailable";
import { getStore } from "@/lib/catalog";
import { STORE_ID } from "@/lib/store-config";
import { MISSING_HEADER, readMissing } from "@/lib/store-missing";
import { storeOnline } from "@/lib/store-availability";
import { getStorefront } from "@/lib/storefront";
import { productPath, storePath } from "@/lib/storefront-paths";
import { requestedPublishedSite } from "@/lib/storefront-request";
import ShopLayout, { generateMetadata as shopMetadata } from "./shops/[storeId]/layout";
import { generateMetadata as storeMetadata } from "./s/[slug]/layout";
import "./globals.css";
import "./s/[slug]/storefront.css";
import "./not-found.css";

// Every address without a page, with a 404 status. The proxy names the store it was meant for (lib/store-missing.ts);
// without one it's PodStore's own. This replaces the root layout, so it brings the whole document.

const wanted = cache(async () => readMissing((await headers()).get(MISSING_HEADER)));

export async function generateMetadata(): Promise<Metadata> {
  const missing = await wanted(), title = { absolute: "Page not found | PodStore" }, robots = { index: false, follow: false };
  const own = { title, robots, referrer: "no-referrer" as const, icons: { icon: [{ url: "/favicon.ico", sizes: "any" }, { url: "/icon.svg", type: "image/svg+xml" }] } };
  if (!missing) return own;
  try {
    if (missing.slug) {
      const [store, given] = await Promise.all([getStorefront(missing.slug, {}, missing.storeId), storeMetadata({ params: Promise.resolve({ slug: missing.slug, storeId: missing.storeId }) })]);
      return { ...own, ...given, title: { absolute: store ? `Page not found | ${store.brand.name}` : "Page not found" }, robots };
    }
    const [site, store, given] = await Promise.all([requestedPublishedSite(missing.storeId), getStore(missing.storeId), shopMetadata({ params: Promise.resolve({ storeId: missing.storeId }) })]);
    return { ...own, icons: given.icons, title: { absolute: `Page not found | ${site?.name ?? store.name}` }, robots };
  } catch { return { ...own, title: { absolute: "Page not found" }, icons: undefined }; }
}

export default async function GlobalNotFound() {
  const missing = await wanted();
  return <html lang="en"><body>{missing?.slug ? await singleStore(missing.storeId, missing.slug) : missing ? await storefront(missing.storeId) : <Plain name="PodStore" href="/" />}</body></html>;
}

async function storefront(storeId: string) {
  const site = await requestedPublishedSite(storeId).catch(() => null);
  if (site) return <ShopLayout params={Promise.resolve({ storeId })}><SiteMissing /></ShopLayout>;
  // A workspace that sells without a storefront: its name and its list of products.
  const store = await getStore(storeId).catch(() => null);
  if (store && !(await storeOnline(storeId))) return <StoreUnavailable name={store.name} />;
  return <Plain name={store?.name ?? "This shop"} href={storeId === STORE_ID ? "/shop" : storePath(storeId)} />;
}

async function singleStore(storeId: string, slug: string) {
  if (!(await storeOnline(storeId))) return <StoreUnavailable />;
  const store = await getStorefront(slug, {}, storeId).catch(() => null);
  if (!store) return storefront(storeId);
  return <StoreFrame store={store}>
    <main className="st-section st-thanks"><div className="st-shell narrow">
      <h1 className="st-display">We can’t find that page</h1>
      <p>The address may be mistyped, or the page may have been taken down.</p>
      <p><a className="st-button" href={productPath({ ...store.product, kind: "physical" })}>Go to {store.product.name}</a></p>
    </div></main>
  </StoreFrame>;
}
function Plain({ name, href }: { name: string; href: string }) {
  return <main className="nf-page">
    <Link href={href} className="nf-name">{name}</Link>
    <h1>We can’t find that page</h1>
    <p>The address may be mistyped, or the page may have been taken down.</p>
    <Link href={href} className="nf-button">{name === "PodStore" ? "Go to PodStore" : "See what we sell"}</Link>
  </main>;
}
