import { notFound } from "next/navigation";
import { customerDetail } from "@/lib/platform-customers";
import { HttpError } from "@/lib/http";
import { CustomerView } from "@/components/customer-view";

export const dynamic = "force-dynamic";

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const customer = await customerDetail(id).catch((error) => {
    if (error instanceof HttpError && error.status === 404) notFound();
    throw error;
  });
  return <CustomerView customer={customer} />;
}
