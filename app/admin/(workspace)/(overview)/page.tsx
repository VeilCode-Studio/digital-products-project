import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { loadCatalogue } from "@/lib/product-catalogue";
import { overviewOrders } from "@/lib/dashboard";
import { NavSection } from "@/components/admin-nav";
import { DashboardView } from "@/components/dashboard-view";
import { Suspense } from "react";
import { NextSteps, NextStepsLoading, PlatformNextStep } from "@/components/checklist/next-steps";
import { isPlatformAdmin } from "@/lib/platform-admin";
import Link from "next/link";
import { Bot } from "lucide-react";
import { countSuggestions } from "@/lib/change-suggestions";
import { platformFeatures } from "@/lib/platform-features";
import "../../products.css";
import "../../site-builder.css";
import "../../workspace-summary.css";
import "../../overview.css";
import "../../suggestions.css";

export const dynamic = "force-dynamic";
export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ days?: string; in?: string }>;
}) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const [params, { items, storefronts }, { flags }] = await Promise.all([
    searchParams,
    loadCatalogue(storeId),
    platformFeatures(),
  ]);
  const place =
    storefronts.find((s) => s.id === params.in)?.id ?? (params.in === "standalone" ? "standalone" : "all");
  const days = [7, 14, 30, 90].find((n) => String(n) === params.days) ?? 14;
  const now = new Date();
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days + 1));
  const scoped = items.filter((i) => place === "all" || i.place === place).map((i) => i.product);
  const [orders, waiting] = await Promise.all([
    overviewOrders(storeId, since, place, new Set(scoped.map((p) => p.id))),
    countSuggestions(storeId).catch(() => 0),
  ]);
  return (
    <>
      <NavSection href="/admin" />
      {waiting > 0 && <p className="cs-reminder"><Bot size={17} aria-hidden="true" /><span>{waiting === 1 ? "An assistant suggested a change to a live product." : `Assistants suggested changes to ${waiting} live products.`}</span><Link href="/admin/connections?tab=assistants#suggestions">Review</Link></p>}
      <DashboardView
        products={scoped}
        orders={orders}
        now={now}
        since={since}
        days={days}
        place={place}
        storefronts={storefronts}
        enabled={flags.storefronts}
      >
        {isPlatformAdmin(owner.id) && <Suspense fallback={null}><PlatformNextStep /></Suspense>}
        <Suspense key={place} fallback={<NextStepsLoading />}><NextSteps storeId={storeId} place={place} /></Suspense>
      </DashboardView>
    </>
  );
}
