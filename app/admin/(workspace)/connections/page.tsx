import Link from "next/link";
import { featureEnabled } from "@/lib/platform-features";
import { workspaceForUser } from "@/lib/workspace";
import { ownerPage } from "@/lib/auth";
import { listConnections, mcpResource } from "@/lib/mcp/oauth";
import { recentActivity } from "@/lib/mcp/activity";
import { connectedAccounts } from "@/lib/connected-accounts";
import { NavSection } from "@/components/admin-nav";
import { ConnectionsView } from "@/components/connections/connections-view";
import { AccountsView } from "@/components/connections/accounts-view";
import { SuppliersView } from "@/components/connections/suppliers-view";
import { CjView } from "@/components/connections/cj-view";
import { cjSummary } from "@/lib/cj-connections";
import { supplierSummary } from "@/lib/suppliers";
import { AssistantCluster } from "@/components/connections/assistant-cluster";
import { SuggestionsPanel } from "@/components/change-suggestions";
import { listSuggestions, recentDecisions } from "@/lib/change-suggestions";
import "../../connections.css";
import "../../suggestions.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Connections" };

export default async function ConnectionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const tab = (await searchParams).tab === "assistants" ? "assistants" : "accounts";
  const tabs = [
    { key: "accounts", label: "Accounts", href: "/admin/connections" },
    { key: "assistants", label: "Assistants", href: "/admin/connections?tab=assistants" },
  ] as const;
  return (
    <>
      <NavSection href="/admin/connections" />
      <div className="admin-page-heading conn-heading">
        <div className="conn-heading-copy">
          <span className="eyebrow">{tab === "accounts" ? "YOUR ACCOUNTS" : "YOUR ASSISTANTS"}</span>
          <h1>Connections</h1>
          <p>{tab === "accounts"
            ? "Payments, print on demand, Pinterest, Google and suppliers: every account PodStore works with, in one place."
            : "Let Claude, ChatGPT, Gemini and their command-line tools read the store, research products, build drafts and suggest changes for you to approve."}</p>
        </div>
        <AssistantCluster />
      </div>
      <nav className="conn-page-tabs" aria-label="Connections">
        {tabs.map((t) => <Link key={t.key} href={t.href} aria-current={tab === t.key ? "page" : undefined} className={tab === t.key ? "is-active" : ""}>{t.label}</Link>)}
      </nav>
      {tab === "accounts" ? await accounts(storeId) : await assistants(storeId)}
    </>
  );
}

async function accounts(storeId: string) {
  const [list, suppliers, cj] = await Promise.all([connectedAccounts(storeId), supplierSummary(storeId), cjSummary(storeId)]);
  return <><AccountsView accounts={list} />{suppliers && <SuppliersView summary={suppliers} />}{cj && <CjView connection={cj.connection} balance={cj.balance} />}</>;
}

async function assistants(storeId: string) {
  const [connections, activity, enabled, reviews, decisions] = await Promise.all([listConnections(storeId), recentActivity(60, storeId), featureEnabled("assistants"), listSuggestions(storeId).catch(() => []), recentDecisions(storeId).catch(() => [])]);
  return <><SuggestionsPanel reviews={reviews} decisions={decisions} /><ConnectionsView enabled={enabled} endpoint={mcpResource()} initialConnections={connections} activity={activity} /></>;
}
