import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { listGiftCards, type GiftCard } from "@/lib/gift-cards";
import { NavSection } from "@/components/admin-nav";
import { GiftCardsView } from "@/components/gift-cards-view";
import { AppNotInstalled } from "@/components/apps-view";
import { appInstalled } from "@/lib/workspace-apps";

export const dynamic = "force-dynamic";
export const metadata = { title: "Gift cards" };

export default async function GiftCardsPage() {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  if (!(await appInstalled(storeId, "gift_cards")))
    return <><NavSection href="/admin/apps" /><div className="admin-page-heading"><div><span className="eyebrow">APPS</span><h1>Gift cards</h1></div></div><AppNotInstalled app="gift_cards" /></>;
  let cards: GiftCard[] | null = null;
  try { cards = await listGiftCards(storeId); }
  catch (error) { console.error("Gift cards unavailable", error instanceof Error ? error.message.slice(0, 200) : ""); }
  return <><NavSection href="/admin/gift-cards" />
    <div className="admin-page-heading">
      <div><span className="eyebrow">A PRESENT THAT BRINGS NEW CUSTOMERS</span><h1>Gift cards</h1><p>Shoppers buy gift cards on your storefront and the code is emailed to the person they choose. You can issue cards yourself too.</p></div>
    </div>
    {cards ? <GiftCardsView cards={cards} />
      : <section className="workspace-panel workspace-error" role="alert"><span className="eyebrow">TRY AGAIN SHORTLY</span><h1>Gift cards couldn&apos;t load.</h1><p>Reload the page in a moment.</p></section>}
  </>;
}
