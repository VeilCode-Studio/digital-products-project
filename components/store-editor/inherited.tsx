"use client";
import Link from "next/link";
import { ArrowUpRight, Link2, PencilLine } from "lucide-react";

/** One group of details that either follows the storefront or is this product's own. */
export function Inherited({ label, summary, own, storefrontId, onOwn, onFollow, children }: {
  label: string; summary: string; own: boolean; storefrontId: string; onOwn: () => void; onFollow: () => void; children: React.ReactNode;
}) {
  return <section className={`sd-group${own ? " is-own" : ""}`} aria-label={label}>
    <header>
      <h3>{label}</h3>
      <span className="sd-source">{own ? <><PencilLine size={13} aria-hidden />Only this product</> : <><Link2 size={13} aria-hidden />From your storefront</>}</span>
    </header>
    {own ? <>{children}<button type="button" className="se-text-button" onClick={onFollow}>Use the storefront&apos;s instead</button></>
      : <div className="sd-inherited">
        <p>{summary}</p>
        <div>
          <button type="button" className="se-text-button" onClick={onOwn}>Use different for this product</button>
          <Link className="se-text-button" href={`/admin/site/${storefrontId}?step=details`}>Change for the whole storefront<ArrowUpRight size={13} aria-hidden /></Link>
        </div>
      </div>}
  </section>;
}
