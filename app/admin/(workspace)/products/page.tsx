import Link from "next/link";
import { ChevronLeft, ChevronRight, LayoutGrid, List, Package, Search } from "lucide-react";
import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { platformFeatures } from "@/lib/platform-features";
import {
  filterCatalogue,
  loadCatalogue,
  parseCatalogueFilters,
  PRODUCT_TYPE_LABELS,
  type CatalogueItem,
} from "@/lib/product-catalogue";
import { formatMoney } from "@/lib/store-config";
import { productPageHref } from "@/lib/product-links";
import { NavSection } from "@/components/admin-nav";
import { CatalogList, artwork } from "@/components/catalog-list";
import { ProductRows } from "@/components/products/product-rows";
import { NewProductMenu } from "@/components/products/new-product-menu";
import { WorkspaceFilter } from "@/components/workspace-filter";
import { Input } from "@/components/ui/input";
import "../../products.css";
import "../../workspace-summary.css";

export const dynamic = "force-dynamic";
const types = ["all", "digital", "physical", "pod"] as const;
const sorts = { default: "Sort", name: "Name A–Z", low: "Price ↑", high: "Price ↓" };
export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const [params, { items, prices, storefronts }, { flags }] = await Promise.all([
    searchParams,
    loadCatalogue(storeId),
    platformFeatures(),
  ]);
  const filters = parseCatalogueFilters(params);
  const places: Record<string, string> = {
    all: "All stores",
    standalone: "Standalone",
    ...Object.fromEntries(storefronts.map((s) => [s.id, s.name])),
  };
  if (!Object.hasOwn(places, filters.place)) filters.place = "all";
  const grid = params.view === "grid";
  const sort = typeof params.sort === "string" && Object.hasOwn(sorts, params.sort) ? params.sort : "default";
  const size = [6, 12, 24, 48].find((n) => String(n) === params.size) ?? 6;
  const shown = filterCatalogue(items, filters);
  const price = ({ product: p }: CatalogueItem) =>
    p.kind === "physical" ? prices.get(p.id) : p.price_amount;
  if (sort === "name") shown.sort((a, b) => a.product.name.localeCompare(b.product.name));
  if (sort === "low" || sort === "high")
    shown.sort((a, b) => {
      const x = price(a),
        y = price(b);
      if (x == null || y == null) return Number(x == null) - Number(y == null);
      return a.product.currency.localeCompare(b.product.currency) || (x - y) * (sort === "low" ? 1 : -1);
    });
  const last = Math.ceil(shown.length / size);
  const page = Math.max(1, Math.min(last, Math.floor(Number(params.page)) || 1));
  const start = (page - 1) * size;
  const slice = shown.slice(start, start + size);
  const live = items.filter((i) => i.product.status === "published").length;
  const state = {
    type: filters.type,
    in: filters.place,
    status: filters.status,
    q: filters.q,
    view: grid ? "grid" : "list",
    size: String(size),
    sort,
  };
  function href(patch: Record<string, string>) {
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...state, ...patch })) {
      if (
        v &&
        v !==
          (
            {
              type: "all",
              in: "all",
              status: "all",
              view: "list",
              size: "6",
              sort: "default",
              page: "1",
            } as Record<string, string>
          )[k]
      )
        query.set(k, v);
    }
    return "/admin/products" + (query.size ? "?" + query : "");
  }
  function options(key: keyof typeof state, labels: Record<string, string>) {
    return Object.entries(labels).map(([value, label]) => ({ label, value, href: href({ [key]: value }) }));
  }
  const pages = Array.from({ length: last }, (_, i) => i + 1).filter(
    (n) =>
      n === 1 ||
      n === last ||
      Math.abs(n - page) <= 1 ||
      last <= 5 ||
      (page === 1 && n === 3) ||
      (page === last && n === last - 2),
  );
  return (
    <>
      <NavSection href="/admin/products" />
      <div className="ws">
        <header className="ws-title">
          <h1>Products</h1>
          <span>
            {live} live · {items.length - live} drafts
          </span>
          <NewProductMenu storefronts={flags.storefronts} />
        </header>
        <section className="ws-card ws-products">
          {!items.length ? (
            <div className="empty-state">
              <Package />
              <h2>Add your first product</h2>
              <p>Choose New product to get started.</p>
            </div>
          ) : (
            <>
              <div className="ws-tabs">
                <nav aria-label="Product type">
                  {types.map((type) => (
                    <Link
                      key={type}
                      aria-current={type === filters.type ? "page" : undefined}
                      href={href({ type })}
                    >
                      {type === "all" ? "All" : PRODUCT_TYPE_LABELS[type]}{" "}
                      <span>{filterCatalogue(items, { ...filters, type }).length}</span>
                    </Link>
                  ))}
                </nav>
                <div>
                  {[List, LayoutGrid].map((Icon, i) => (
                    <Link
                      key={i}
                      href={href({ view: i ? "grid" : "list", page: String(page) })}
                      aria-label={i ? "Grid view" : "List view"}
                      aria-current={Boolean(i) === grid ? "page" : undefined}
                    >
                      <Icon size={18} />
                    </Link>
                  ))}
                </div>
              </div>
              <div className="ws-tools">
                <form role="search" action="/admin/products" key={filters.q}>
                  {Object.entries(state).map(
                    ([k, v]) => k !== "q" && <input key={k} type="hidden" name={k} value={v} />,
                  )}
                  <button aria-label="Search">
                    <Search size={18} />
                  </button>
                  <Input
                    type="search"
                    name="q"
                    aria-label="Search by name or SKU"
                    placeholder="Search by name or SKU"
                    defaultValue={filters.q}
                    maxLength={80}
                  />
                </form>
                <WorkspaceFilter
                  icon="store"
                  label="Store"
                  value={filters.place}
                  options={options("in", places)}
                />
                <WorkspaceFilter
                  label="Status"
                  value={filters.status}
                  options={options("status", { all: "All statuses", published: "Live", draft: "Draft" })}
                />
                <WorkspaceFilter
                  label="Sort products"
                  icon="sort"
                  value={sort}
                  options={options("sort", sorts)}
                />
              </div>
              {shown.length === 0 ? (
                <div className="empty-state">
                  <Search />
                  <h2>No matching products</h2>
                  <Link href="/admin/products">Clear filters</Link>
                </div>
              ) : (
                <>
                  {grid ? (
                    <CatalogList
                      products={slice.map((i) => i.product)}
                      prices={prices}
                      details={
                        new Map(
                          slice.map((i) => [
                            i.product.id,
                            { type: i.type, typeLabel: PRODUCT_TYPE_LABELS[i.type], placeName: i.placeName },
                          ]),
                        )
                      }
                    />
                  ) : (
                    <ProductRows
                      key={JSON.stringify([state, page, slice.map((i) => i.product.id)])}
                      rows={slice.map((i) => {
                        const p = i.product,
                          amount = price(i),
                          physical = p.kind === "physical";
                        return {
                          id: p.id,
                          name: p.name,
                          type: PRODUCT_TYPE_LABELS[i.type],
                          store: p.storefront_id ? i.placeName : "Standalone",
                          live: p.status === "published",
                          physical,
                          manage: physical && !p.storefront_id,
                          revision: p.revision,
                          src: artwork(p),
                          url: productPageHref(p),
                          price:
                            amount == null
                              ? "Not set"
                              : (physical ? "From " : "") + formatMoney(amount, p.currency),
                        };
                      })}
                    />
                  )}
                  <footer className="ws-pages">
                    <span>
                      {start + 1} to {start + slice.length} of {shown.length} products
                    </span>
                    <div>
                      Rows per page{" "}
                      <WorkspaceFilter
                        label="Rows per page"
                        value={String(size)}
                        options={options("size", { "6": "6", "12": "12", "24": "24", "48": "48" })}
                      />
                    </div>
                    <nav aria-label="Product pages">
                      {page > 1 ? (
                        <Link aria-label="Previous page" href={href({ page: String(page - 1) })}>
                          <ChevronLeft />
                        </Link>
                      ) : (
                        <span>
                          <ChevronLeft />
                        </span>
                      )}
                      {pages.map((n, i) => (
                        <span key={n}>
                          {i > 0 && pages[i - 1] < n - 1 && "…"}
                          <Link
                            aria-current={page === n ? "page" : undefined}
                            href={href({ page: String(n) })}
                          >
                            {n}
                          </Link>
                        </span>
                      ))}
                      {page < last ? (
                        <Link aria-label="Next page" href={href({ page: String(page + 1) })}>
                          <ChevronRight />
                        </Link>
                      ) : (
                        <span>
                          <ChevronRight />
                        </span>
                      )}
                    </nav>
                  </footer>
                </>
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}
