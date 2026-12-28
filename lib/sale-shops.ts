import "server-only";
import { listStorefronts } from "./storefronts";
import { liveProducts } from "./site-products";
import { siteVariables } from "./store-site";

/** What the sale editor and the code form choose from: each storefront, its collections and its products on sale. */
export type SaleShop = {
  id: string; name: string; published: boolean; vars: Record<string, string>; announcement: string;
  collections: { id: string; name: string; count: number }[];
  products: { id: string; name: string; image: string | null; price: number | null; currency: string }[];
};

export async function saleShops(storeId: string): Promise<SaleShop[]> {
  const [fronts, live] = await Promise.all([listStorefronts(storeId), liveProducts(storeId).catch(() => [])]);
  return fronts.flatMap((row) => {
    const site = row.site_published ?? row.site_draft;
    if (!site) return [];
    const products = live.filter((product) => product.storefrontId === row.id);
    const ids = new Set(products.map((product) => product.id));
    return [{
      id: row.id, name: site.name, published: !!row.site_published, vars: siteVariables(site.look), announcement: site.announcement ?? "",
      collections: site.collections.map((entry) => ({ id: entry.id, name: entry.name, count: entry.productIds.filter((id) => ids.has(id)).length })),
      products: products.map(({ id, name, image, price, currency }) => ({ id, name, image, price, currency })),
    }];
  });
}
