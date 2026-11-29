import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { listProducts } from "@/lib/catalog";
import { recentOrders } from "@/lib/dashboard";
import { NavSection } from "@/components/admin-nav";
import { DashboardView } from "@/components/dashboard-view";
import { merchantSetup } from "@/lib/merchant-setup";
import { SetupReminder } from "@/components/setup-guide";
import { STORE_ID } from "@/lib/store-config";
import "../../setup.css";

export const dynamic = "force-dynamic";
export default async function Dashboard() {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const [products, orders] = await Promise.all([listProducts(false, undefined, storeId), recentOrders(100, storeId)]);
  const setup = storeId !== STORE_ID ? await merchantSetup(storeId, products) : null;
  return <><NavSection href="/admin" />{setup && !setup.finished && <SetupReminder completed={setup.completed} total={setup.steps.length} />}<DashboardView products={products} orders={orders} /></>;
}
