import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { targetValue, type LinkChoice } from "@/lib/link-choices";
import { linkAddresses, linkStats, listShortLinks } from "@/lib/short-links";
import { NavSection } from "@/components/admin-nav";
import { ShortLinks, type LinkRow } from "@/components/short-links";

export const dynamic = "force-dynamic";
export default async function LinksPage({ searchParams }: { searchParams: Promise<{ product?: string | string[] }> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const { product: chosen } = await searchParams;
  let rows: LinkRow[] | null = null, choices: LinkChoice[] = [];
  try {
    const [links, where] = await Promise.all([listShortLinks(storeId), linkAddresses(storeId)]);
    const stats = await linkStats(links, storeId);
    choices = where.choices;
    rows = links.map((link) => ({ ...link, address: where.address(link), opens: where.choiceFor(link).value === targetValue(link) ? targetValue(link) : null, ...(stats.get(link.slug) ?? { orders: 0, revenue: 0, currency: null, clicks7d: 0 }) }));
  } catch (error) {
    // Most likely the short links migration hasn't been applied to this database yet.
    console.error("Short links unavailable", error instanceof Error ? error.message.slice(0, 200) : "");
  }
  return <><NavSection href="/admin/links" />
    <div className="admin-page-heading">
      <div><span className="eyebrow">LINKS PEOPLE CAN TYPE</span><h1>Short links</h1><p>Readable links for videos and captions. They use your store&apos;s own web address when it&apos;s connected, and count the clicks and sales each one brings in.</p></div>
    </div>
    {rows ? <ShortLinks key={String(chosen ?? "")} initial={typeof chosen === "string" ? `product:${chosen}` : undefined} links={rows} choices={choices} />
      : <section className="workspace-panel workspace-error" role="alert"><span className="eyebrow">ONE STEP LEFT</span><h1>Short links aren&apos;t set up on this database yet.</h1><p>The short links database update needs to be applied before links can be created here.</p></section>}
  </>;
}
