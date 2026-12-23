import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { loadCatalogue } from "@/lib/product-catalogue";
import { NavSection } from "@/components/admin-nav";
import { SingleProductStores } from "@/components/single-product-stores";
import "../../site-builder.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Single-product stores" };

/** Physical products with a site of their own at /s/<slug>. Storefront products stay in their storefront. */
export default async function StoresPage() {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const { items, prices } = await loadCatalogue(storeId);
  const stores = items.filter((item) => item.type !== "digital" && item.place === "standalone").map((item) => item.product);
  return (
    <>
      <NavSection href="/admin/stores" />
      <SingleProductStores stores={stores} prices={prices} />
    </>
  );
}
