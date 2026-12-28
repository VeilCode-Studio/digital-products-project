import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { appInstalled } from "@/lib/workspace-apps";
import { automationView, sendingShops } from "@/lib/email-automations";
import { findSender, senderAddress, shopDomains } from "@/lib/email-senders";
import { marketingState } from "@/lib/ses";
import { OWN_SHOP } from "@/lib/email-automations-shared";
import { describeDiscount, listDiscountCodes } from "@/lib/discount-codes";
import { listProducts } from "@/lib/catalog";
import { NavSection } from "@/components/admin-nav";
import { AppNotInstalled } from "@/components/apps-view";
import { AutomationsView, type AutomationsData } from "@/components/automations-view";
import "../email-tools.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Email automations" };

export default async function AutomationsPage({ searchParams }: { searchParams: Promise<{ shop?: string }> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const heading = (
    <div className="admin-page-heading">
      <div><span className="eyebrow">EMAILS THAT SEND THEMSELVES</span><h1>Email automations</h1><p>Write a welcome once, and every new subscriber gets it at the right moment.</p></div>
    </div>
  );
  if (!(await appInstalled(storeId, "email_automations"))) return <><NavSection href="/admin/apps" />{heading}<AppNotInstalled app="email_automations" /></>;
  const { shop: asked } = await searchParams;
  let data: AutomationsData | null = null;
  try {
    const shops = await sendingShops(storeId);
    const shop = shops.find((s) => s.id === asked)?.id ?? shops[0].id, storefrontId = shop === OWN_SHOP ? null : shop;
    const [automation, sender, domains, service, products, codes] = await Promise.all([
      automationView(storeId, storefrontId), findSender(storeId, storefrontId), shopDomains(storeId), marketingState().catch(() => ({ state: "waiting" as const })),
      listProducts(false, undefined, storeId), listDiscountCodes(storeId).catch(() => []),
    ]);
    data = {
      shop, shops, automation, sender: sender && { name: sender.from_name, address: senderAddress(sender), replyTo: sender.reply_to, postalAddress: sender.postal_address, status: sender.status }, hasDomain: !!domains[shop]?.length, service: service.state, ownerEmail: owner.email ?? null,
      // A shop's emails show its own products.
      products: products.filter((p) => p.status === "published" && (p.storefront_id ?? null) === storefrontId).map((p) => ({ value: p.id, label: p.name })),
      files: products.filter((p) => p.kind === "digital" && p.storage_path && (p.storefront_id ?? null) === storefrontId).map((p) => ({ value: p.id, label: p.name })),
      codes: codes.filter((c) => c.usable && c.scope === "all").map((c) => ({ value: c.code, label: `${c.code} · ${describeDiscount(c)}` })),
    };
  } catch (error) { console.error("Email automations unavailable", error instanceof Error ? error.message.slice(0, 200) : ""); }
  return <><NavSection href="/admin/automations" />
    {data ? <AutomationsView key={data.shop} data={data} />
      : <section className="workspace-panel workspace-error" role="alert"><span className="eyebrow">TRY AGAIN SHORTLY</span><h1>Email automations couldn&apos;t load.</h1><p>Reload the page in a moment.</p></section>}
  </>;
}
