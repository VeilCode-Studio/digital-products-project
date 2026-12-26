import Link from "next/link";
import { requireWorkspace } from "@/lib/workspace";
import { listStorefronts } from "@/lib/storefronts";
import { NavSection } from "@/components/admin-nav";
import {
  CreateStorefrontButton,
  PreviewStorefrontButton,
} from "@/components/catalog/storefront-actions";
import { DeleteStoreButton } from "@/components/delete-store-button";
import { Store, ArrowUpRight, Paintbrush } from "lucide-react";
import { Button } from "@/components/ui/button";
import "../../site-builder.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "Your storefronts" };
export default async function Storefronts() {
  const { storeId } = await requireWorkspace(),
    rows = await listStorefronts(storeId);
  return (
    <>
      <NavSection href="/admin/site" />
      <header className="admin-page-heading storefront-manager-heading">
        <div>
          <span className="eyebrow">YOUR BRANDS, YOUR WAY</span>
          <h1>Your storefronts</h1>
          <p>Each brand has its own catalog, collections, look and address.</p>
        </div>
        <CreateStorefrontButton />
      </header>
      <div className="storefront-manager-grid">
        {rows.map((row) => {
          const site = row.site_draft ?? row.site_published;
          if (!site) return null;
          return (
            <article key={row.id} className="storefront-manager-card">
              <div
                className="storefront-miniature"
                style={{
                  background: site.look.background,
                  color: site.look.text,
                }}
              >
                <span style={{ background: site.look.surface }} />
                <strong>{site.name}</strong>
                <i style={{ background: site.look.accent }} />
              </div>
              <div className="storefront-manager-copy">
                <span className="badge">
                  {row.site_published ? "Live" : "Draft"} ·{" "}
                  {site.mode === "catalog" ? "Catalog" : "Spotlight"}
                </span>
                <h2>{site.name}</h2>
                <p>
                  {site.productIds?.length ?? 0} products ·{" "}
                  {site.collections.length} collections
                </p>
                <Button
                  nativeButton={false}
                  render={<Link href={`/admin/site/${row.id}`} />}
                  className="button primary"
                >
                  <Paintbrush size={16} />
                  Open studio
                </Button>
                <PreviewStorefrontButton storefrontId={row.id} />
                <div className="single-store-manage">
                  <DeleteStoreButton name={site.name} revision={row.revision} storefront storefrontId={row.id} />
                </div>
                {row.site_published && (
                  <Link href={`/sites/${row.id}`} target="_blank">
                    Visit live storefront <ArrowUpRight size={14} />
                  </Link>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {!rows.length && (
        <section className="workspace-panel empty-state">
          <Store size={34} />
          <h2>Your next brand starts here.</h2>
          <p>Create a storefront, then add the products that belong to it.</p>
          <CreateStorefrontButton />
        </section>
      )}
    </>
  );
}
