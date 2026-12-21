import { listCustomers } from "@/lib/platform-customers";
import { signupFunnel } from "@/lib/signup-events";
import { CustomersTable } from "@/components/customers-table";
import { SignupFunnelCard } from "@/components/signup-funnel";
import { platformOwnerOnly } from "./gate";

export const dynamic = "force-dynamic";

export default async function CustomersPage() {
  await platformOwnerOnly();
  const [customers, funnel] = await Promise.all([listCustomers(), signupFunnel().catch(() => null)]);
  return (
    <div className="customers">
      <header className="customers-head">
        <h1>Customers</h1>
        <p>The people who run stores on PodStore. Their shoppers are not listed here.</p>
      </header>
      <CustomersTable customers={customers} />
      <SignupFunnelCard funnel={funnel} />
    </div>
  );
}
