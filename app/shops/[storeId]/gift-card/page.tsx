import { notFound } from "next/navigation";
import { requestedPublishedSite } from "@/lib/storefront-request";
import { GiftCardShop } from "@/components/catalog/gift-card-shop";
import { STORE_UUID } from "@/lib/storefront-paths";
import { storefrontMetadata } from "@/lib/storefront-seo";
export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const site = STORE_UUID.test(storeId) ? await requestedPublishedSite(storeId) : null;
  if (!site?.giftCards?.enabled) return { title: "Gift cards" };
  return storefrontMetadata(storeId, site, { path: "/gift-card", title: "Gift cards", description: `Give a ${site.name} gift card, delivered by email.` });
}
/** A storefront's gift card page (lib/gift-cards.ts), shown only when the owner sells gift cards. */
export default async function GiftCardPage({ params, searchParams }: {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<{ sent?: string }>;
}) {
  const { storeId } = await params;
  if (!STORE_UUID.test(storeId)) notFound();
  const site = await requestedPublishedSite(storeId);
  if (!site?.giftCards?.enabled) notFound();
  const { sent } = await searchParams;
  return <GiftCardShop site={site} storeId={storeId} sent={sent === "1"} />;
}
