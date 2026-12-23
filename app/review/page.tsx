import type { Metadata } from "next";
import { cache, type ReactNode } from "react";
import { SiteHeader } from "@/components/site/chrome";
import { ReviewForm } from "@/components/site/review-form";
import { ShopMailPage } from "@/components/shop-mail-page";
import { reviewContext } from "@/lib/reviews";
import { orderShop, shopFromLink, shopPageMetadata } from "@/lib/shop-identity";
import { monaSans } from "../studio-fonts";
import "../studio.css";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ token?: string; rating?: string; shop?: string }> };

const read = cache(async (searchParams: Props["searchParams"]) => {
  const { token, rating, shop: link } = await searchParams;
  const context = await reviewContext(token).catch(() => null);
  const shop = context ? await orderShop(context.order) : await shopFromLink(link).catch(() => null);
  return { token, rating, context, shop };
});

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return shopPageMetadata((await read(searchParams)).shop, "Leave a review");
}

/** Where the review request email leads: stars (pre-filled if a star in the email was tapped), a few words, a name. */
export default async function ReviewPage({ searchParams }: Props) {
  const { token, rating, context, shop } = await read(searchParams);
  const preset = Number(rating);
  const content: ReactNode = !context ? <>
    <p className="vc-eyebrow">Reviews</p>
    <h1 className="vc-heading">This review link isn&apos;t valid.</h1>
    <p className="vc-body">It may be incomplete. Reply to your order email and we&apos;ll help.</p>
  </> : context.review && context.review.status !== "pending" ? <>
    <p className="vc-eyebrow">Reviews</p>
    <h1 className="vc-heading">Thanks, your review is live.</h1>
    <p className="vc-body">It helps other people decide. We really appreciate it.</p>
  </> : <ReviewForm token={token!} productName={context.productName.split(":")[0].trim()}
    initial={{
      rating: context.review?.rating ?? (Number.isInteger(preset) && preset >= 1 && preset <= 5 ? preset : 0),
      title: context.review?.title ?? "", body: context.review?.body ?? "", name: context.review?.display_name ?? context.suggestedName,
    }} editing={!!context.review} />;
  // The shop's own page; only what PodStore's own shop sold keeps PodStore's header.
  if (shop || !context) return <ShopMailPage shop={shop}><div className="vc shop-mail-review vc-review">{content}</div></ShopMailPage>;
  return (
    <div className={`vc ${monaSans.variable}`}>
      <SiteHeader nav={false} />
      <main className="vc-wrap vc-unavailable vc-review">{content}</main>
    </div>
  );
}
