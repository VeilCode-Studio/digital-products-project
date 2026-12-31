import type { Metadata } from "next";
import { Check, Mail } from "lucide-react";
import { ShopMailPage } from "@/components/shop-mail-page";
import { ownStorefront, shopFromLink, shopIdentity, shopPageMetadata } from "@/lib/shop-identity";
import { findByUnsubscribeToken } from "@/lib/subscribers";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ token?: string; shop?: string; e?: string; done?: string }> };

async function read(searchParams: Props["searchParams"]) {
  const { token, shop: link, e: email, done } = await searchParams;
  const subscriber = done ? null : await findByUnsubscribeToken(token).catch(() => null);
  // The shop the email came from, as long as it is one of the workspace's; else the one they signed up on.
  const shop = subscriber
    ? await shopIdentity(subscriber.store_id, await ownStorefront(link, subscriber.store_id).catch(() => null) ?? subscriber.storefront_id)
    : await shopFromLink(link).catch(() => null);
  return { token, email: typeof email === "string" && /^[0-9a-f-]{36}$/.test(email) ? email : null, done, subscriber, shop };
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { shop } = await read(searchParams);
  return shopPageMetadata(shop ?? null, "Unsubscribe");
}

/** The unsubscribe link in emails opens this page; the button does the unsubscribing (never the link itself). */
export default async function UnsubscribePage({ searchParams }: Props) {
  const { token, email, done, subscriber, shop } = await read(searchParams);
  const already = subscriber && !subscriber.marketing_consent;
  return (
    <ShopMailPage shop={shop}>
      {done || already ? <>
        <span className="shop-mail-mark"><Check size={30} aria-hidden="true" /></span>
        <h1>You&apos;re unsubscribed.</h1>
        <p>We won&apos;t send you product news or offers again. Emails about anything you buy still arrive as usual.</p>
        {shop?.url && <a className="shop-mail-button" href={shop.url}>Back to {shop.name}</a>}
      </> : subscriber ? <>
        <span className="shop-mail-mark"><Mail size={28} aria-hidden="true" /></span>
        <h1>Stop emails about new products and offers?</h1>
        <p>This stops marketing emails to <strong>{subscriber.email}</strong>. Emails about anything you buy still arrive as usual.</p>
        <form method="post" action={`/api/unsubscribe?token=${encodeURIComponent(token ?? "")}${shop ? `&shop=${shop.id}` : ""}${email ? `&e=${email}` : ""}`}>
          <input type="hidden" name="from" value="page" />
          <button type="submit" className="shop-mail-button">Unsubscribe</button>
        </form>
      </> : <>
        <span className="shop-mail-mark"><Mail size={28} aria-hidden="true" /></span>
        <h1>This link isn&apos;t valid.</h1>
        <p>It may be incomplete. Reply to any email from us and we&apos;ll take you off the list.</p>
      </>}
    </ShopMailPage>
  );
}
