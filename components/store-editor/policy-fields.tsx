"use client";
import { POLICY_KINDS, POLICY_TITLES } from "@/lib/store-policies";
import type { DetailGroupId } from "@/lib/store-details";
import type { UsRule } from "@/lib/shipping-countries";
import { Segmented, TextArea, TextField } from "./fields";
import type { PoliciesDraft } from "./draft";

// The questions behind the policy pages, one group at a time. A storefront's Store details and a product's
// Policies tab ask the same ones, so they always read the same.

export type PolicyGroupId = Exclude<DetailGroupId, "shipping">;
type Props = { group: PolicyGroupId; policies: PoliciesDraft; set: (patch: Partial<PoliciesDraft>) => void };

export function PolicyFields({ group, policies, set }: Props) {
  const number = (label: string, key: "processingMin" | "processingMax" | "lostParcelDays" | "returnWindowDays" | "refundDays", help?: string) =>
    <TextField label={label} type="number" inputMode="numeric" value={policies[key]} help={help} onChange={(value) => set({ [key]: value })} />;
  switch (group) {
    case "seller": return <>
      <TextField label="Seller name" required max={120} value={policies.sellerName} placeholder="Lumora Ltd, or your full name" help="The person or registered business that sells. Named in the terms and privacy policy." onChange={(sellerName) => set({ sellerName })} />
      <TextField label="Business address" optional max={300} value={policies.sellerAddress} help="Needed for UK and EU sales. You can add it later." onChange={(sellerAddress) => set({ sellerAddress })} />
      <TextField label="Governing law" required max={120} value={policies.governingLaw} list="se-law" placeholder="England and Wales" help="Where disputes are decided. Usually where you or your business are based." onChange={(governingLaw) => set({ governingLaw })} />
      <datalist id="se-law"><option value="England and Wales" /><option value="Scotland" /><option value="the State of Delaware, USA" /><option value="the State of New York, USA" /><option value="Uganda" /></datalist>
    </>;
    case "orders": return <>
      <div className="se-grid-2">
        {number("Processing from", "processingMin")}
        {number("Processing to", "processingMax", "Business days to prepare an order before it ships.")}
      </div>
      {number("Missing parcel window", "lostParcelDays", "Days after the estimated delivery date to report a parcel that hasn't arrived.")}
    </>;
    case "returns": return <>
      <div className="se-grid-2">
        {number("Return window", "returnWindowDays", "Days after delivery. 0 means only damaged, faulty or wrong items.")}
        {number("Refund time", "refundDays", "Business days to refund once a return arrives or a claim is approved.")}
      </div>
      {policies.returnWindowDays.trim() !== "0" && <Segmented label="Change-of-mind return postage is paid by" value={policies.returnShippingPaidBy}
        options={[{ value: "customer", label: "The customer" }, { value: "store", label: "The store" }]} onChange={(returnShippingPaidBy) => set({ returnShippingPaidBy })} />}
    </>;
    case "support": return <TextField label="Reply time" max={80} value={policies.responseTime} placeholder="within 1–2 business days" help={'Completes the sentence "We\'ll reply …"'} onChange={(responseTime) => set({ responseTime })} />;
    case "extra": return <>
      <p className="field-help">Optional. Each is added at the end of its page. Leave a blank line between paragraphs.</p>
      {POLICY_KINDS.map((kind) => <TextArea key={kind} label={POLICY_TITLES[kind]} optional max={3000} rows={3} value={policies.extra[kind]}
        onChange={(paragraph) => set({ extra: { ...policies.extra, [kind]: paragraph } })} />)}
    </>;
  }
}

const range = (min: string, max: string, unit: string) => `${min === max || !max ? min || "?" : `${min || "?"}–${max}`} ${unit}`;

/** What a group says now, in a line or two. */
export function policySummary(group: PolicyGroupId, policies: PoliciesDraft): string {
  switch (group) {
    case "seller": return [policies.sellerName || "No seller name yet", policies.sellerAddress, policies.governingLaw ? `Law of ${policies.governingLaw}` : "No governing law yet"].filter(Boolean).join(" · ");
    case "orders": return `Ships after ${range(policies.processingMin, policies.processingMax, "business days")} · missing parcels reported within ${policies.lostParcelDays} days`;
    case "returns": return `${policies.returnWindowDays.trim() === "0" ? "Only damaged, faulty or wrong items" : `${policies.returnWindowDays} days · return postage paid by ${policies.returnShippingPaidBy === "store" ? "the store" : "the customer"}`} · refunds in ${policies.refundDays} business days`;
    case "support": return `We'll reply ${policies.responseTime}`;
    case "extra": {
      const pages = POLICY_KINDS.filter((kind) => policies.extra[kind].trim()).map((kind) => POLICY_TITLES[kind]);
      return pages.length ? `Added to ${pages.join(", ")}` : "None";
    }
  }
}

/** Who pays US delivery, in the merchant's words. */
export const RULES: { value: UsRule; label: string; text: string }[] = [
  { value: "supplier", label: "Charge the supplier's price", text: "Shoppers pay what CJ or Printful charges for their address, checked live at checkout. Products you ship yourself use the delivery price you typed." },
  { value: "free", label: "Free delivery", text: "Shoppers see free US delivery. You pay the supplier's charge, and your profit figures count it." },
  { value: "rates", label: "Your own prices", text: "Shoppers pay the delivery prices you type on each product, whatever the supplier charges you." },
];
export const ruleOf = (rule: UsRule) => RULES.find((entry) => entry.value === rule)!;

export function RuleChoice({ value, onChange, name }: { value: UsRule; onChange: (rule: UsRule) => void; name: string }) {
  return <fieldset className="sd-rules">
    <legend className="sr-only">Who pays US delivery</legend>
    {RULES.map((rule) => <label key={rule.value} className={value === rule.value ? "is-active" : ""}>
      <input type="radio" name={name} value={rule.value} checked={value === rule.value} onChange={() => onChange(rule.value)} />
      <span><strong>{rule.label}</strong><small>{rule.text}</small></span>
    </label>)}
  </fieldset>;
}
