import Link from "next/link";
import { notFound } from "next/navigation";
import { getStore, listProducts } from "@/lib/catalog";
import { ProductTile, SiteFooter, SiteHeader } from "@/components/site/chrome";
import { monaSans } from "@/app/studio-fonts";
import { productPath, STORE_UUID } from "@/lib/storefront-paths";
import "@/app/studio.css";
import { siteBaseForRequest } from "@/lib/site-domains";
import {
  requestedPublishedSite,
  requestSiteProducts as siteProducts,
} from "@/lib/storefront-request";
import { SiteHome } from "@/components/catalog/site-view";
import { JsonLd } from "@/components/site/json-ld";
import { siteImageUrl, storefrontMetadata, storefrontUrl } from "@/lib/storefront-seo";
import { storefrontLd } from "@/lib/seo";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

/** The brand's name, plus its description's first sentence when that is short enough for a title. */
function homeTitle(name: string, description: string) {
  const first = description.split(/(?<=[.!?])\s/)[0]?.replace(/[.!]$/, "").trim() ?? "";
  return first && name.length + first.length <= 62 && first.toLowerCase() !== name.toLowerCase() ? `${name} | ${first}` : name;
}

export async function generateMetadata({ params }: { params: Promise<{ storeId: string }> }): Promise<Metadata> {
  const { storeId } = await params;
  const site = STORE_UUID.test(storeId) ? await requestedPublishedSite(storeId) : null;
  if (!site) return {};
  return storefrontMetadata(storeId, site, { path: "", title: { absolute: homeTitle(site.name, site.description) } });
}

export default async function Shop({
  params,
}: {
  params: Promise<{ storeId: string }>;
}) {
  const { storeId } = await params;
  if (!STORE_UUID.test(storeId)) notFound();
  const store = await getStore(storeId).catch(() => null);
  if (!store) notFound();
  const site = await requestedPublishedSite(storeId);
  if (site) {
    const base = await siteBaseForRequest(storeId);
    const url = await storefrontUrl(storeId);
    return (
      <>
        <JsonLd data={storefrontLd(site, url, siteImageUrl(site.logoPath, `${url}/`))} />
        <SiteHome
          site={site}
          products={await siteProducts(storeId, true, base)}
          base={base}
        />
      </>
    );
  }
  const products = await listProducts(true, undefined, storeId);
  return (
    <div className={`vc ${monaSans.variable}`}>
      <SiteHeader store={store} nav={false} />
      <main className="vc-wrap vc-legal" id="collection">
        <h1 className="vc-heading">{store.name}</h1>
        <p>{store.bio || store.tagline}</p>
        <div className="vc-product-grid">
          {products.map((product) =>
            product.kind === "digital" ? (
              <ProductTile key={product.id} product={product} />
            ) : (
              <article key={product.id}>
                <h2>
                  <Link href={productPath(product)}>{product.name}</Link>
                </h2>
                <p>{product.tagline}</p>
              </article>
            ),
          )}
          {!products.length && (
            <p>New products are on their way. Check back soon.</p>
          )}
        </div>
      </main>
      <SiteFooter
        store={store}
        products={products.filter((p) => p.kind === "digital")}
        support={store.support_email}
        base={`/shops/${storeId}/`}
      />
    </div>
  );
}
