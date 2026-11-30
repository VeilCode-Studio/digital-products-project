import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { billingData } from "@/lib/billing";
import { BillingPanel } from "@/components/billing-panel";
import { NavSection } from "@/components/admin-nav";
import "../../billing.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "Plans & billing" };
export default async function Billing() {
  const owner = await ownerPage(),
    { storeId } = await workspaceForUser(owner.id);
  return (
    <>
      <NavSection href="/admin/billing" />
      <BillingPanel data={await billingData(storeId)} />
    </>
  );
}
