import type { Metadata } from "next";
import { SiteHeader } from "@/components/site/chrome";
import { findNewsletterConfirmation } from "@/lib/subscribers";
import { monaSans } from "../../studio-fonts";
import "../../studio.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Confirm your subscription", robots: { index: false, follow: false } };

type Props = { searchParams: Promise<{ token?: string; done?: string; invalid?: string }> };

/** The newsletter confirmation link opens this page; the button confirms (never the link itself). */
export default async function ConfirmPage({ searchParams }: Props) {
  const { token, done, invalid } = await searchParams;
  const pending = done || invalid ? null : await findNewsletterConfirmation(token).catch(() => null);
  return (
    <div className={`vc ${monaSans.variable}`}>
      <SiteHeader nav={false} />
      <main className="vc-wrap vc-unavailable">
        <p className="vc-eyebrow">Newsletter</p>
        {done ? <>
          <h1 className="vc-heading">You&apos;re subscribed.</h1>
          <p className="vc-body">Thanks! You&apos;ll hear about new products and offers. Every email has a link to unsubscribe.</p>
        </> : pending ? <>
          <h1 className="vc-heading">Get emails from {pending.storeName}?</h1>
          <p className="vc-body">Confirm to hear about new products and offers. You can unsubscribe from any email.</p>
          <form method="post" action={`/api/newsletter/confirm?token=${encodeURIComponent(token ?? "")}`} style={{ marginTop: 32 }}>
            <button type="submit" className="vc-button">Yes, subscribe me</button>
          </form>
        </> : <>
          <h1 className="vc-heading">This link has expired.</h1>
          <p className="vc-body">Confirmation links work for a week. Sign up again on the shop and we&apos;ll send a fresh one.</p>
        </>}
      </main>
    </div>
  );
}
