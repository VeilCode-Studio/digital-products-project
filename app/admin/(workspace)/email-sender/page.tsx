import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { getStore } from "@/lib/catalog";
import { sendingShops } from "@/lib/email-automations";
import { listSenders, senderView, shopDomains } from "@/lib/email-senders";
import { marketingState } from "@/lib/ses";
import { OWN_SHOP } from "@/lib/email-automations-shared";
import { NavSection } from "@/components/admin-nav";
import { EmailSenderView } from "@/components/email-sender-view";
import type { SenderShopView } from "@/components/email-sender-panel";
import { listDomains } from "@/lib/domains";
import "../email-tools.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Email senders" };

export default async function EmailSenderPage({ searchParams }: { searchParams: Promise<{ shop?: string }> }) {
  const { shop: selected } = await searchParams;
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  let data: { shops: SenderShopView[]; service: "off" | "waiting" | "live" } | null = null;
  try {
    const [shops, senders, domains, service, store, added] = await Promise.all([sendingShops(storeId), listSenders(storeId), shopDomains(storeId), marketingState().catch(() => ({ state: "waiting" as const })), getStore(storeId), listDomains(storeId)]);
    data = {
      service: service.state,
      shops: shops.map((shop) => {
        const own = shop.id === OWN_SHOP, sender = senders.find((s) => s.storefront_id === (own ? null : shop.id));
        return { ...shop, ...(own ? { name: store.name, note: "single-product stores" } : {}),
          pendingDomain: added.find((d) => d.status !== "active" && (d.role ?? "primary") === "primary" && d.storefront_id === shop.id)?.hostname ?? null, sender: sender ? senderView(sender) : null, domains: domains[shop.id] ?? [], defaults: { fromName: own ? store.name : shop.name, replyTo: store.support_email || owner.email || "" } };
      }),
    };
  } catch (error) { console.error("Email sender unavailable", error instanceof Error ? error.message.slice(0, 200) : ""); }
  return <><NavSection href="/admin/email-sender" />
    {data ? <EmailSenderView {...data} selected={selected} />
      : <section className="workspace-panel workspace-error" role="alert"><span className="eyebrow">TRY AGAIN SHORTLY</span><h1>Email senders couldn&apos;t load.</h1><p>Reload the page in a moment.</p></section>}
  </>;
}
