import Link from "next/link";
import type { User } from "@supabase/supabase-js";
import { ArrowUpRight } from "lucide-react";
import type { PlatformFeatureFlags } from "@/lib/platform-feature-definitions";
import type { AppKey } from "@/lib/apps";
import { Brand } from "./store";
import { AdminProfileMenu, SignOutButton } from "./admin-account-menu";
import { AdminNav, AdminNavProvider } from "./admin-nav";
import { AdminContent } from "./admin-content";
import { ownerProfile } from "@/lib/owner-profile";
import { PlanProgressChip } from "./plan-progress-chip";
import type { PlanProgress } from "@/lib/plan-progress";
import { monaSans, overviewInter } from "@/app/studio-fonts";
import { SidebarToggle } from "./sidebar-toggle";
import { MobileAdminMenu } from "./mobile-admin-menu";
import { GlobalSearch } from "./global-search";
import { TopbarTitle } from "./topbar-title";
import { OwnStoreLinks } from "./own-store-links";

/**
 * The workspace frame: sidebar, top bar and content area. It is rendered once by the workspace layout
 * (app/admin/(workspace)/layout.tsx), so it stays put while pages and their loading states swap inside it.
 */
export function AdminShell({
  children,
  storeName = "PodStore",
  owner,
  storefrontHref = "/",
  platformAdmin = false,
  featureFlags,
  apps,
  sidebarCollapsed = false,
  planProgress,
  ownHosts = [],
}: {
  children: React.ReactNode;
  /** Older callers named the active link; the nav now reads it from the URL. */
  active?: string;
  storeName?: string;
  storefrontHref?: string;
  platformAdmin?: boolean;
  /** PodStore's own workspace (STORE_ID), which has a few pages others don't. */
  featureFlags?: PlatformFeatureFlags;
  /** Installed apps (lib/apps.ts); their pages join the sidebar. */
  apps?: readonly AppKey[];
  owner?: Pick<User, "email" | "user_metadata">;
  /** The owner folded the sidebar to icons last time. */
  sidebarCollapsed?: boolean;
  /** The current trial or billing period, shown as a quiet "day 6 of 14" chip. */
  planProgress?: PlanProgress | null;
  /** The workspace's own domains, so opening one from here marks the merchant's device (lib/own-visits.ts). */
  ownHosts?: string[];
}) {
  const profile = ownerProfile(owner);
  const navigation = (
    <>
      <Brand name={storeName} />
      <AdminNav featureFlags={featureFlags} apps={apps} platformAdmin={platformAdmin} />
      <div className="sidebar-bottom">
        <Link href={storefrontHref} target="_blank" rel="noopener noreferrer">
          View your store <ArrowUpRight size={17} />
        </Link>
        <SignOutButton />
        <span className="sidebar-footnote">A little structure. More good work.</span>
      </div>
    </>
  );
  return (
    <AdminNavProvider>
      <OwnStoreLinks hosts={ownHosts} />
      <div
        className={`admin-shell ${monaSans.variable} ${overviewInter.variable}`}
        data-sidebar={sidebarCollapsed ? "collapsed" : "open"}
      >
        <aside className="admin-sidebar">{navigation}</aside>
        <div className="admin-main">
          <header className="admin-topbar">
            <div className="admin-topbar-title">
              <SidebarToggle initialCollapsed={sidebarCollapsed} />
              <MobileAdminMenu font={monaSans.variable}>{navigation}</MobileAdminMenu>
              <TopbarTitle />
              <span className="mobile-store-name">{storeName}</span>
            </div>
            <div className="admin-topbar-actions">
              <GlobalSearch featureFlags={featureFlags} apps={apps} />
              {planProgress && <PlanProgressChip progress={planProgress} />}
              <Link href={storefrontHref} target="_blank" rel="noopener noreferrer">
                Your storefront <ArrowUpRight size={14} />
              </Link>
              <AdminProfileMenu profile={profile} storeName={storeName} />
            </div>
          </header>
          <AdminContent>{children}</AdminContent>
        </div>
      </div>
    </AdminNavProvider>
  );
}
