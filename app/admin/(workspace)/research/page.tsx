import { STORE_ID } from "@/lib/store-config";
import { workspaceForUser } from "@/lib/workspace";
import { ownerPage } from "@/lib/auth";
import { listResearch } from "@/lib/research";
import { metaConfigured } from "@/lib/meta-ads";
import { cjConfigured } from "@/lib/cj";
import { appInstalled } from "@/lib/workspace-apps";
import { pinterestConfigured, pinterestConnected } from "@/lib/pinterest";
import { NavSection } from "@/components/admin-nav";
import { ResearchWorkspace } from "@/components/research/research-workspace";
import "../../research.css";
import "../pinterest/pinterest-admin.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Product research" };

export default async function ResearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const [items, pinterestApp, printful, params] = await Promise.all([
    listResearch(storeId),
    pinterestConfigured() ? appInstalled(storeId, "pinterest").catch(() => false) : false,
    appInstalled(storeId, "printful").catch(() => false),
    searchParams,
  ]);
  const pinterest = pinterestApp ? { connected: await pinterestConnected(storeId) } : null;
  const source = typeof params.source === "string" ? params.source : null;
  return <><NavSection href="/admin/research" />
    <div className="admin-page-heading">
      <div><span className="eyebrow">FIND THE NEXT WINNER</span><h1>Product research</h1><p>Spot what&apos;s selling and what people search for, check the numbers, then turn it into a store and a Pin.</p></div>
    </div>
    <ResearchWorkspace initialItems={items} meta={storeId === STORE_ID && metaConfigured()} cj={storeId === STORE_ID && cjConfigured()} pinterest={pinterest} printful={printful} initialSource={source} />
  </>;
}
