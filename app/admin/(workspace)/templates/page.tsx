import { requireWorkspace } from "@/lib/workspace";
import { platformFeatures } from "@/lib/platform-features";
import { listStorefronts } from "@/lib/storefronts";
import { NavSection } from "@/components/admin-nav";
import { TemplateLibrary, type LibraryStorefront } from "@/components/catalog/template-library";
import { storeFontVariables } from "@/app/s/[slug]/fonts";
import "../../site-builder.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Templates" };

export default async function Templates({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { storeId } = await requireWorkspace();
  const [{ flags }, { tab }] = await Promise.all([platformFeatures(), searchParams]);
  const rows = flags.storefronts ? await listStorefronts(storeId) : [];
  const storefronts: LibraryStorefront[] = rows.flatMap((row) => {
    const site = row.site_draft ?? row.site_published;
    return site ? [{ id: row.id, name: site.name, template: site.template, live: !!row.site_published }] : [];
  });
  return (
    <div className={storeFontVariables}>
      <NavSection href="/admin/templates" />
      <header className="admin-page-heading">
        <div>
          <span className="eyebrow">DESIGNS FOR EVERY STORE</span>
          <h1>Templates</h1>
          <p>
            Ready-made looks for your storefronts and single-product pages. Each one is a starting point: change
            colours, fonts and blocks as much as you like.
          </p>
        </div>
      </header>
      <TemplateLibrary
        storefronts={storefronts}
        storefrontsEnabled={flags.storefronts}
        initialTab={tab === "products" ? "products" : tab === "storefronts" ? "storefronts" : "themes"}
      />
    </div>
  );
}
