import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { listProducts, getStore } from "@/lib/catalog";
import { additionalConsents, listSubscribers } from "@/lib/subscribers";
import { workspaceBrands, subscriberSegments } from "@/lib/campaigns";
import { readView, SUBSCRIBER_STATES } from "@/lib/record-list";
import { NavSection } from "@/components/admin-nav";
import { SubscribersView } from "@/components/subscribers-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Subscribers" };

export default async function SubscribersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const [store, products, list] = await Promise.all([getStore(storeId), listProducts(false, "digital", storeId), listSubscribers(storeId).catch(() => null)]);
  const [segments, shops, confirmations] = list ? await Promise.all([
    subscriberSegments(storeId).catch(() => null), workspaceBrands(storeId), additionalConsents(storeId),
  ]) : [null, [], []];
  const brands = [...shops, { id: "standalone", name: "Standalone products" }];
  const byPerson = new Map<string, typeof confirmations>();
  for (const row of confirmations) byPerson.set(row.subscriber_id, [...(byPerson.get(row.subscriber_id) ?? []), row]);
  const view = readView(await searchParams, SUBSCRIBER_STATES, brands.map(brand => brand.id));
  return <><NavSection href="/admin/subscribers" />
    {list ? <SubscribersView
      giftProductId={store.gift_product_id ?? null}
      products={products.map((product) => ({ id: product.id, name: product.name, hasFile: !!product.storage_path, live: product.status === "published" }))}
      subscribers={list.subscribers.map((entry) => ({ id: entry.id, email: entry.email, marketing: entry.marketing_consent, source: entry.source, consented: entry.consented_at, wording: entry.consent_text, confirmations: byPerson.get(entry.id) ?? [], unsubscribed: entry.unsubscribed_at, joined: entry.created_at, downloads: entry.download_count, lists: segments?.get(entry.id) ?? null, storefront: entry.storefront_id }))}
      summary={list.summary} brands={brands} view={view} />
      : <section className="workspace-panel workspace-error" role="alert"><span className="eyebrow">TRY AGAIN SHORTLY</span><h1>Subscribers couldn&apos;t load.</h1><p>Reload the page in a moment.</p></section>}
  </>;
}
