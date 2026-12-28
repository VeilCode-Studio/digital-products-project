import { getEnv } from "@/lib/env";
import { feedPath } from "@/lib/google-feed";
import { requireCatalogFeature } from "@/lib/platform-features";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Check } from "lucide-react";
import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { getCatalogProduct, getStore } from "@/lib/catalog";
import { loadStoreEditor } from "@/lib/manage-stores";
import { installedApps } from "@/lib/workspace-apps";
import { relatedChoices } from "@/lib/related-products";
import { productPageHref } from "@/lib/product-links";
import { publicProductUrl } from "@/lib/domains";
import { productPath } from "@/lib/storefront-paths";
import { storefrontName } from "@/lib/storefront-seo";
import { NavSection } from "@/components/admin-nav";
import { LaunchPanel } from "@/components/launch/launch-panel";
import { ProductEditor } from "@/components/product-editor";
import { StoreEditor } from "@/components/store-editor/store-editor";
import { getDownloadAvailability } from "@/lib/product-files";
import "../../../site-builder.css";
import { listSuggestions } from "@/lib/change-suggestions";
import "../../../store-editor.css";
import "../../../store-details.css";
import "../../../suggestions.css";

export const dynamic = "force-dynamic";
export default async function EditProduct({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const product = await getCatalogProduct((await params).id, storeId);
  if (!product) notFound();
  await requireCatalogFeature(product.storefront_id);
  if (product.kind === "physical") {
    const [data, apps, liveUrl, suggestions] = await Promise.all([
      loadStoreEditor(product.id, storeId),
      installedApps(storeId).catch(() => null),
      publicProductUrl(product).catch(() => undefined),
      listSuggestions(storeId, product.id).catch(() => []),
    ]);
    return (
      <>
        <NavSection
          href={product.storefront_id ? "/admin/site" : "/admin/stores"}
        />
        <StoreEditor
          key={`${product.id}-${data.product.revision}`}
          data={data}
          suggestion={suggestions[0] ?? null}
          apps={apps}
          liveUrl={liveUrl}
          feedUrl={product.storefront_id ? undefined : new URL(feedPath({ productId: product.id }), getEnv().APP_URL).toString()}
        />
      </>
    );
  }
  const [downloadStatus, related, apps, store, brand] = await Promise.all([
    getDownloadAvailability(product.storage_path),
    relatedChoices(product.id, storeId),
    installedApps(storeId).catch(() => null),
    getStore(storeId),
    storefrontName(storeId, product.storefront_id),
  ]);
  if (product.id === "lead-to-kickoff" && !product.templates_url)
    product.templates_url = process.env.L2K_TEMPLATES_URL ?? null;
  const published = product.status === "published";
  return (
    <>
      <NavSection
        href={product.storefront_id ? "/admin/site" : "/admin/products"}
      />
      <Link
        href={
          product.storefront_id
            ? `/admin/site/${product.storefront_id}`
            : "/admin/products"
        }
        className="back-link"
      >
        <ArrowLeft size={15} />
        {product.storefront_id
          ? "Back to storefront catalog"
          : "All products"}
      </Link>
      <div className="admin-page-heading">
        <div>
          <span className="eyebrow">THE DETAILS MAKE THE DIFFERENCE</span>
          <h1>Edit product</h1>
          <p>Make it useful. Make it yours.</p>
        </div>
        <div className="admin-heading-actions">
          <Link
            className="button secondary"
            href={`/admin/domains?product=${encodeURIComponent(product.id)}`}
          >
            Domains
          </Link>
          {(await searchParams).saved && (
            <span className="save-success" role="status">
              <Check size={16} /> Product saved
            </span>
          )}
          <a
            className="button secondary"
            href={productPageHref(product)}
            target="_blank"
            rel="noopener noreferrer"
            title={published ? undefined : "Only you can see a draft's page"}
          >
            {published ? "View page" : "Preview page"}{" "}
            <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </div>
      </div>
      {published && <section className="workspace-panel form-panel"><LaunchPanel productId={product.id} refresh={product.revision} /></section>}
      <ProductEditor
        key={`${product.id}-${product.revision}`}
        product={product}
        id={product.id}
        related={related}
        downloadStatus={downloadStatus}
        apps={apps}
        siteName={brand ?? store.name}
        pageUrl={productPath(product)}
      />
    </>
  );
}
