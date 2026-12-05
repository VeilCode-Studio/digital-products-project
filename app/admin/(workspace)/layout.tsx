import { publicSiteUrl } from "@/lib/site-domains";
import { storePath } from "@/lib/storefront-paths";
import { ownerPage } from "@/lib/auth";
import { getStore } from "@/lib/catalog";
import { workspaceForUser } from "@/lib/workspace";
import { AdminShell } from "@/components/admin-shell";
import { isPlatformAdmin } from "@/lib/platform-admin";
import { platformFeatures } from "@/lib/platform-features";
import {billingConfig,workspaceBilling} from '@/lib/billing-access';
import {hasSellingAccess} from '@/lib/billing-plans';
import {workspaceAccess} from "@/lib/workspace-access";
import { installedApps } from "@/lib/workspace-apps";
import {WorkspaceAccessBoundary} from "@/components/workspace-access-boundary";
import Link from 'next/link';
import { cookies } from "next/headers";
import { SIDEBAR_COOKIE } from "@/components/sidebar-toggle";
import '../billing.css';

/**
 * Every signed-in workspace page shares this frame, so moving between pages only swaps the content
 * area and the sidebar never leaves the screen. Pages still check the owner themselves.
 */
export default async function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const store = await getStore(storeId);
  const { flags } = await platformFeatures();
  const billing = (await billingConfig()).enabled ? await workspaceBilling(storeId) : undefined;
  const apps = await installedApps(storeId).catch(() => undefined);
  return (
    <AdminShell
      owner={owner}
      platformAdmin={isPlatformAdmin(owner.id)}
      featureFlags={flags}
      apps={apps}
      sidebarCollapsed={(await cookies()).get(SIDEBAR_COOKIE)?.value === "collapsed"}
      storeName={store.name}
      storefrontHref={
        flags.storefronts && store.site_published
          ? await publicSiteUrl(storeId)
          : storePath(storeId) || "/"
      }
    >
      {billing!==undefined&&!hasSellingAccess(billing)&&<div className="workspace-billing-notice"><span>Your workspace has a 14-day trial. Choose a subscription to continue afterwards. Your login and saved work stay available.</span><Link href="/admin/billing">Plans & billing ↗</Link></div>}
      <WorkspaceAccessBoundary allowed={(await workspaceAccess(storeId)).allowed}>{children}</WorkspaceAccessBoundary>
    </AdminShell>
  );
}
