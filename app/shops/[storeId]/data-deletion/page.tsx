import { LegalPage, shopLegalMetadata } from "@/components/site/legal-page";
import "@/app/studio.css";
export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: Promise<{ storeId: string }> }) { return shopLegalMetadata("data-deletion", (await params).storeId); }
export default async function Page({ params }: { params: Promise<{ storeId: string }> }) { return <LegalPage kind="data-deletion" storeId={(await params).storeId} />; }
