import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { billingData } from "@/lib/billing";
import { BillingPanel } from "@/components/billing-panel";
import { NavSection } from "@/components/admin-nav";
import { parsePlanChoice } from "@/lib/plan-choice";
import "../../billing.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "Plans & billing" };
export default async function Billing({ searchParams }: { searchParams: Promise<{ plan?: string; interval?: string }> }) {
  const owner = await ownerPage(),
    { storeId } = await workspaceForUser(owner.id);
  const query = await searchParams;
  // A pricing link wins over what was picked at signup.
  const chosen = parsePlanChoice(query.plan, query.interval) ?? parsePlanChoice(owner.user_metadata?.chosen_plan, owner.user_metadata?.chosen_interval);
  return (
    <>
      <NavSection href="/admin/billing" />
      <BillingPanel data={await billingData(storeId)} chosen={chosen} />
    </>
  );
}
