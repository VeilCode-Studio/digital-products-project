import type { Metadata } from "next";
import { Check, Clock, Mail } from "lucide-react";
import { ShopMailPage } from "@/components/shop-mail-page";
import { shopFromLink } from "@/lib/shop-identity";
import { findNewsletterConfirmation } from "@/lib/subscribers";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ token?: string; shop?: string; done?: string; invalid?: string }> };

async function read(searchParams: Props["searchParams"]) {
  const { token, shop: link, done, invalid } = await searchParams;
  const pending = done || invalid ? null : await findNewsletterConfirmation(token).catch(() => null);
  return { token, done, pending, shop: pending?.shop ?? await shopFromLink(link).catch(() => null) };
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { shop, done } = await read(searchParams);
  return {
    title: { absolute: `${done ? "You're subscribed" : "Confirm your subscription"}${shop ? ` | ${shop.name}` : ""}` },
    robots: { index: false, follow: false },
    ...(shop?.icon ? { icons: { icon: shop.icon, apple: shop.icon } } : {}),
  };
}

/** The newsletter confirmation link opens this page; the button confirms (never the link itself). */
export default async function ConfirmPage({ searchParams }: Props) {
  const { token, done, pending, shop } = await read(searchParams);
  return (
    <ShopMailPage shop={shop}>
      {done ? <>
        <span className="shop-mail-mark"><Check size={30} aria-hidden="true" /></span>
        <h1>You&apos;re on the list.</h1>
        <p>{shop ? <>Thanks for subscribing to <strong>{shop.name}</strong>. </> : "Thanks for subscribing. "}You&apos;ll hear about new products and offers, and every email has a link to unsubscribe.</p>
        {shop?.url && <a className="shop-mail-button" href={shop.url}>Continue shopping</a>}
      </> : pending ? <>
        <span className="shop-mail-mark"><Mail size={28} aria-hidden="true" /></span>
        <h1>Get emails from {pending.shop.name}?</h1>
        <p>Confirm that <strong>{pending.email}</strong> should hear about new products and offers. You can unsubscribe from any email.</p>
        <form method="post" action={`/api/newsletter/confirm?token=${encodeURIComponent(token ?? "")}&shop=${pending.shop.id}`}>
          <button type="submit" className="shop-mail-button">Yes, subscribe me</button>
        </form>
      </> : <>
        <span className="shop-mail-mark"><Clock size={28} aria-hidden="true" /></span>
        <h1>This link no longer works.</h1>
        <p>Each link works once, for a week. If you&apos;ve already confirmed, you&apos;re all set. If not, sign up again on {shop ? shop.name : "the shop"} and we&apos;ll send a fresh one.</p>
        {shop?.url && <a className="shop-mail-button" href={shop.url}>Back to {shop.name}</a>}
      </>}
    </ShopMailPage>
  );
}
