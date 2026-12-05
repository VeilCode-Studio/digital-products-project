import type { Metadata } from "next";
import { getSupabase } from "@/lib/supabase";
import { STORE_ID } from "@/lib/store-config";
import { brandIconSource, iconMetadata } from "@/lib/site-icons";
import type { Brand } from "@/lib/store-themes";

/**
 * A single-product store's own browser-tab icon, on every page of it (store, checkout, policies). A store
 * inside a storefront keeps the storefront's icon (app/shops/[storeId]/layout.tsx).
 */
export async function generateMetadata({ params }: { params: Promise<{ slug: string; storeId?: string }> }): Promise<Metadata> {
  const { slug, storeId = STORE_ID } = await params;
  if (!/^[a-z0-9-]{1,120}$/.test(slug)) return {};
  const { data } = await getSupabase().from("products").select("id,name,brand,storefront_id,status")
    .eq("store_id", storeId).eq("slug", slug).eq("kind", "physical").is("deleted_at", null).maybeSingle();
  if (!data || data.storefront_id || data.status !== "published") return {};
  return { icons: iconMetadata("store", data.id, brandIconSource((data.brand ?? {}) as Partial<Brand>, data.name)) };
}

export default function SingleStoreLayout({ children }: { children: React.ReactNode }) {
  return children;
}
