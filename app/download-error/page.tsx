import type { Metadata } from "next";
import { cache } from "react";
import { Clock } from "lucide-react";
import { ShopMailPage } from "@/components/shop-mail-page";
import { shopFromLink, shopPageMetadata } from "@/lib/shop-identity";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ shop?: string }> };
const shopFor = cache(async (searchParams: Props["searchParams"]) => shopFromLink((await searchParams).shop).catch(() => null));

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return shopPageMetadata(await shopFor(searchParams), "Download link unavailable");
}

const PODSTORE_SUPPORT = "support@veilcode.studio";

/** Where a used-up or expired download link leads, dressed as the shop it was bought from. */
export default async function DownloadError({ searchParams }: Props) {
  const shop = await shopFor(searchParams);
  if (!shop) return (
    <main className="delivery-page">
      <p className="studio">PodStore</p>
      <h1>This link has expired or reached its download limit.</h1>
      <p>Email <a href={`mailto:${PODSTORE_SUPPORT}`}>{PODSTORE_SUPPORT}</a> with your purchase email and we&apos;ll send a fresh one.</p>
    </main>
  );
  return (
    <ShopMailPage shop={shop}>
      <span className="shop-mail-mark"><Clock size={28} aria-hidden="true" /></span>
      <h1>This download link has ended.</h1>
      <p>It has expired or reached its download limit. {shop.supportEmail
        ? <>Email <a href={`mailto:${shop.supportEmail}`}>{shop.supportEmail}</a> from the address you used and we&apos;ll send a fresh one.</>
        : <>Reply to the email it came in and we&apos;ll send a fresh one.</>}</p>
      {shop.url && <a className="shop-mail-button" href={shop.url}>Back to {shop.name}</a>}
    </ShopMailPage>
  );
}
