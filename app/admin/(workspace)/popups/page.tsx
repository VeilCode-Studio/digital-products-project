import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { listProducts } from "@/lib/catalog";
import { listStorefronts } from "@/lib/storefronts";
import { listDiscountCodes, describeDiscount } from "@/lib/discount-codes";
import { listPopups, type PopupRow } from "@/lib/popups";
import { storefrontMediaBase } from "@/lib/storefront";
import { siteVariables } from "@/lib/store-site";
import { appInstalled } from "@/lib/workspace-apps";
import { NavSection } from "@/components/admin-nav";
import { AppNotInstalled } from "@/components/apps-view";
import { PopupsAdmin, type BrandOption } from "@/components/popups-admin";
import { storeFontVariables } from "@/app/s/[slug]/fonts";
import "./popups-admin.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pop-ups" };

export default async function PopupsPage({ searchParams }: { searchParams: Promise<{ product?: string | string[]; edit?: string | string[] }> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const heading = (
    <div className="admin-page-heading">
      <div><span className="eyebrow">CAMPAIGNS ON YOUR STOREFRONTS</span><h1>Pop-ups</h1><p>Black Friday, Christmas, a sign-up offer or a new arrival: pick a template, set the dates, and it switches itself on and off.</p></div>
    </div>
  );
  if (!(await appInstalled(storeId, "popups")))
    return <><NavSection href="/admin/apps" />{heading}<AppNotInstalled app="popups" /></>;
  const { product: chosen, edit } = await searchParams;
  let popups: PopupRow[] | null = null;
  try { popups = await listPopups(storeId); }
  catch (error) { console.error("Pop-ups unavailable", error instanceof Error ? error.message.slice(0, 200) : ""); }
  const [storefronts, products, codes] = await Promise.all([
    listStorefronts(storeId).catch(() => []),
    // Every published product: listProducts(true) alone means the single-product stores only.
    listProducts(false, undefined, storeId).then((rows) => rows.filter((row) => row.status === "published")).catch(() => []),
    listDiscountCodes(storeId).catch(() => []),
  ]);
  const feature = products.find((p) => p.id === chosen);
  const brands: BrandOption[] = storefronts.flatMap((row) => {
    const site = row.site_published ?? row.site_draft;
    return site ? [{ id: row.id, name: site.name, vars: siteVariables(site.look) }] : [];
  });
  return <><NavSection href="/admin/popups" />
    {heading}
    {popups ? (
      <PopupsAdmin
        key={`${chosen ?? ""}${edit ?? ""}`}
        editId={typeof edit === "string" ? edit : undefined}
        initial={popups}
        feature={feature ? { productId: feature.id, storefrontId: feature.storefront_id ?? null } : undefined}
        brands={brands}
        products={products.map((p) => ({ id: p.id, name: p.name, price: p.price_amount, currency: p.currency }))}
        codes={codes.filter((c) => !c.sale_id).map((c) => ({ code: c.code, label: `${c.code} · ${describeDiscount(c)}`, usable: c.usable }))}
        mediaBase={storefrontMediaBase()}
        fontClass={storeFontVariables}
      />
    ) : <section className="workspace-panel workspace-error" role="alert"><span className="eyebrow">TRY AGAIN SHORTLY</span><h1>Pop-ups couldn&apos;t load.</h1><p>Reload the page in a moment.</p></section>}
  </>;
}
