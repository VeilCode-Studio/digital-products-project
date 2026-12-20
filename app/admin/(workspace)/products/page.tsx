import Link from "next/link";
import { Package, Search, X } from "lucide-react";
import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { filterCatalogue, loadCatalogue, parseCatalogueFilters, PRODUCT_TYPE_LABELS, type CatalogueFilters, type ProductType } from "@/lib/product-catalogue";
import { NavSection } from "@/components/admin-nav";
import { CatalogList } from "@/components/catalog-list";
import { NewProductMenu } from "@/components/products/new-product-menu";
import "../../products.css";

export const dynamic = "force-dynamic";

const TYPES: (ProductType | "all")[] = ["all", "digital", "physical", "pod"];
const STATUSES: { key: CatalogueFilters["status"]; label: string }[] = [{ key: "all", label: "Any status" }, { key: "published", label: "Live" }, { key: "draft", label: "Draft" }];

/** The address for the list with some filters changed; the defaults are left out so links stay short. */
function hrefWith(filters: CatalogueFilters, patch: Partial<CatalogueFilters>) {
  const next = { ...filters, ...patch };
  const params = new URLSearchParams();
  if (next.type !== "all") params.set("type", next.type);
  if (next.place !== "all") params.set("in", next.place);
  if (next.status !== "all") params.set("status", next.status);
  if (next.q) params.set("q", next.q);
  const query = params.toString();
  return query ? `/admin/products?${query}` : "/admin/products";
}

/** Every product in the workspace, whatever it is and wherever it sells, with filters by type, place and status. */
export default async function ProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const filters = parseCatalogueFilters(await searchParams);
  const { items, prices, storefronts } = await loadCatalogue(storeId);
  const shown = filterCatalogue(items, filters);
  const typeCount = (type: ProductType | "all") => filterCatalogue(items, { ...filters, type }, []).length;
  const places = [
    { key: "all", label: "Everywhere" },
    { key: "standalone", label: "Standalone" },
    ...storefronts.map((s) => ({ key: s.id, label: s.name })),
  ];
  const filtered = filters.type !== "all" || filters.place !== "all" || filters.status !== "all" || !!filters.q;
  const live = shown.filter((item) => item.product.status === "published").length;
  const details = new Map(items.map((item) => [item.product.id, { type: item.type, typeLabel: PRODUCT_TYPE_LABELS[item.type], placeName: item.placeName }]));

  return <>
    <NavSection href="/admin/products" />
    <div className="admin-page-heading">
      <div>
        <span className="eyebrow">YOUR CATALOGUE</span>
        <h1>Products</h1>
        <p>Every product you sell: downloads, physical products and print on demand, on their own pages or inside your storefronts.</p>
      </div>
      <div className="admin-heading-actions"><NewProductMenu /></div>
    </div>

    {items.length > 0 && <div className="prod-filters">
      <nav className="prod-types" aria-label="Product type">
        {TYPES.map((type) => <Link key={type} href={hrefWith(filters, { type })} aria-current={filters.type === type ? "page" : undefined}>
          {type === "all" ? "All" : PRODUCT_TYPE_LABELS[type]} <span>{typeCount(type)}</span>
        </Link>)}
      </nav>
      <form className="prod-search" action="/admin/products" role="search">
        {filters.type !== "all" && <input type="hidden" name="type" value={filters.type} />}
        {filters.place !== "all" && <input type="hidden" name="in" value={filters.place} />}
        {filters.status !== "all" && <input type="hidden" name="status" value={filters.status} />}
        <Search size={15} aria-hidden />
        <input type="search" name="q" defaultValue={filters.q} placeholder="Search by name" aria-label="Search products by name" />
      </form>
      <div className="prod-refine">
        {places.length > 2 && <nav className="prod-chips" aria-label="Where it sells">
          {places.map((place) => <Link key={place.key} href={hrefWith(filters, { place: place.key })} aria-current={filters.place === place.key ? "page" : undefined}>{place.label}</Link>)}
        </nav>}
        <nav className="prod-chips" aria-label="Status">
          {STATUSES.map((status) => <Link key={status.key} href={hrefWith(filters, { status: status.key })} aria-current={filters.status === status.key ? "page" : undefined}>{status.label}</Link>)}
        </nav>
      </div>
    </div>}

    <section className="workspace-panel">
      <div className="panel-heading">
        <h2>{filtered ? "Matching products" : "All products"} <span className="count">{shown.length}</span></h2>
        <span className="prod-heading-side">
          <span className="muted">{live} live</span>
          {filtered && <Link href="/admin/products" className="prod-clear"><X size={13} aria-hidden /> Clear filters</Link>}
        </span>
      </div>
      {shown.length ? <CatalogList products={shown.map((item) => item.product)} prices={prices} details={details} />
        : items.length ? <div className="empty-state">
          <Search size={27} />
          <h3>Nothing matches these filters.</h3>
          <p>Try another type or place, or clear the filters to see every product.</p>
          <Link href="/admin/products" className="button secondary">Clear filters</Link>
        </div>
        : <div className="empty-state">
          <Package size={29} />
          <h3>A home for your first product.</h3>
          <p>Upload a guide, open a single-product store, or put your design on a Printful product.</p>
          <NewProductMenu />
        </div>}
    </section>
    <p className="workspace-note">Storefront products open in the same editor. Their place in each storefront is set in Storefronts.</p>
  </>;
}
