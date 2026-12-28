"use client";
import Link from "next/link";
import { ArrowUpRight, Scale } from "lucide-react";
import { POLICY_KINDS, POLICY_TITLES } from "@/lib/store-policies";
import { DETAIL_GROUPS, type StoreDetails } from "@/lib/store-details";
import { Inherited } from "./inherited";
import { PolicyFields, policySummary, type PolicyGroupId } from "./policy-fields";
import { policiesDraft, type Draft, type PoliciesDraft } from "./draft";

type Props = {
  draft: Draft; update: (update: (draft: Draft) => Draft) => void; previewBase: string | null;
  /** The storefront this product belongs to and its details; without one the product has only its own. */
  storefront?: { id: string; details: StoreDetails } | null;
};
const GROUPS = DETAIL_GROUPS.filter((group) => group.id !== "shipping") as (Extract<(typeof DETAIL_GROUPS)[number], { id: PolicyGroupId }>)[];

export function PoliciesTab({ draft, update, previewBase, storefront = null }: Props) {
  const set = (patch: Partial<PoliciesDraft>) => update((current) => ({ ...current, policies: { ...current.policies, ...patch } }));
  // A storefront without details yet takes them from its first finished product.
  const shared = storefront && Object.keys(storefront.details.policies).length ? storefront : null;
  const own = draft.own ?? [];

  return <section className="workspace-panel form-panel">
    <div className="form-section-heading"><span className="step-number"><Scale size={15} aria-hidden /></span><div><h2>Store policies</h2><p>Shipping, returns, terms, privacy and contact pages, written from these answers and your shipping rates.</p></div></div>
    {storefront && !shared && <p className="se-note"><span>These become your storefront&apos;s details once this product is complete, so you only answer them once. You can also <Link href={`/admin/site/${storefront.id}?step=details`}>fill them in for the storefront</Link> first.</span></p>}

    {GROUPS.map((group) => {
      const fields = <PolicyFields group={group.id} policies={draft.policies} set={set} />;
      if (!shared) return group.id === "extra"
        ? <details key={group.id} className="se-details"><summary>Add your own paragraphs</summary>{fields}</details>
        : <div key={group.id}><h3 className="se-subhead">{group.label}</h3>{fields}</div>;
      const keys: readonly string[] = group.keys;
      return <Inherited key={group.id} label={group.label} summary={policySummary(group.id, draft.policies)} own={own.some((key) => keys.includes(key))} storefrontId={shared.id}
        onOwn={() => update((current) => ({ ...current, own: [...new Set([...(current.own ?? []), ...group.keys])] }))}
        onFollow={() => update((current) => {
          const details = policiesDraft(shared.details.policies);
          const back = group.id === "orders" ? { processingMin: details.processingMin, processingMax: details.processingMax, lostParcelDays: details.lostParcelDays }
            : Object.fromEntries(group.keys.map((key) => [key, details[key as keyof PoliciesDraft]]));
          return { ...current, own: (current.own ?? []).filter((key) => !keys.includes(key)), policies: { ...current.policies, ...back } };
        })}>{fields}</Inherited>;
    })}

    <p className="se-note"><span>These pages are a careful starting point, not legal advice. Read them on your store, and have them reviewed before you sell at volume.</span></p>
    {previewBase && <div className="se-policy-links">
      <span className="se-label-text">Read them on your store <span className="optional">Last saved version</span></span>
      <ul>{POLICY_KINDS.map((kind) => <li key={kind}><a href={`${previewBase}/policies/${kind}?preview=1`} target="_blank" rel="noopener noreferrer">{POLICY_TITLES[kind]}<ArrowUpRight size={13} aria-hidden /></a></li>)}</ul>
    </div>}
  </section>;
}
