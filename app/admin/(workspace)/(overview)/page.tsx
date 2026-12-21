import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { loadCatalogue } from "@/lib/product-catalogue";
import { overviewOrders } from "@/lib/dashboard";
import { NavSection } from "@/components/admin-nav";
import { DashboardView } from "@/components/dashboard-view";
import { merchantSetup } from "@/lib/merchant-setup";
import { SetupReminder } from "@/components/setup-guide";
import { STORE_ID } from "@/lib/store-config";
import { platformFeatures } from "@/lib/platform-features";
import "../../setup.css";
import "../../products.css";
import "../../site-builder.css";
import "../../workspace-summary.css";
import "../../overview.css";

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
  const products = items.map((i) => i.product);
  const scoped = items.filter((i) => place === "all" || i.place === place).map((i) => i.product);
  const [setup, orders] = await Promise.all([
    storeId !== STORE_ID ? merchantSetup(storeId, products) : null,
    overviewOrders(storeId, since, place, new Set(scoped.map((p) => p.id))),
  ]);
  return (
    <>
      <NavSection href="/admin" />
      {setup && !setup.finished && <SetupReminder completed={setup.completed} total={setup.steps.length} />}
      <DashboardView
        products={scoped}
        orders={orders}
        now={now}
        since={since}
        days={days}
        place={place}
        storefronts={storefronts}
        enabled={flags.storefronts}
      />
    </>
  );
}
