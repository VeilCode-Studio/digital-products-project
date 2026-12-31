"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { CircleAlert, MailCheck } from "lucide-react";
import { OWN_SHOP, SERIES } from "@/lib/email-automations-shared";
import type { FollowUps } from "@/lib/email-automations";
import "./sign-up-follow-up.css";

// Shown wherever a merchant sets up a place to collect email addresses: what those people will hear next, or a
// warning that they'd hear nothing.

let asked: { at: number; answer: Promise<FollowUps> } | null = null;
function followUps() {
  if (!asked || Date.now() - asked.at > 30_000) {
    const answer = fetch("/api/admin/automations").then(async (r) => { if (!r.ok) throw new Error(); return (await r.json() as { shops: FollowUps }).shops; });
    asked = { at: Date.now(), answer };
    answer.catch(() => { asked = null; });
  }
  return asked.answer;
}
const list = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

/** `shops`: the storefronts people sign up on; empty means every one of them. `once`: what makes them a subscriber there. */
export function SignUpFollowUp({ shops, once = "Once they confirm" }: { shops?: string[]; once?: string }) {
  const [all, setAll] = useState<FollowUps | null>(null);
  useEffect(() => {
    let here = true;
    followUps().then((found) => { if (here) setAll(found); }).catch(() => {});
    return () => { here = false; };
  }, []);
  if (!all) return null;
  const places = Object.entries(all).filter(([id]) => (shops?.length ? shops.includes(id) : id !== OWN_SHOP || Object.keys(all).length === 1));
  if (!places.length) return null;
  return <div className="follow-up" role="note">{places.map(([id, shop]) => {
    const href = `/admin/automations?shop=${encodeURIComponent(id)}`, name = places.length > 1 ? `${shop.name}: ` : "";
    const later = shop.on.filter((key) => key !== "signup").map((key) => (key === "win_back" ? `${SERIES[key].name.toLowerCase()} (after ${shop.quietDays} days without an order)` : key === "checkout" ? `${SERIES[key].name.toLowerCase()} (if they tick the box in the bag)` : SERIES[key].name.toLowerCase()));
    const good = shop.canSend && shop.on.includes("signup");
    return (
      <p key={id} className={good ? "is-good" : "is-warning"}>
        {good ? <MailCheck size={16} aria-hidden="true" /> : <CircleAlert size={16} aria-hidden="true" />}
        <span>{name}{!shop.canSend ? <>This shop can&apos;t send emails yet, so people who sign up won&apos;t hear from you. <Link href={`/admin/email-sender?shop=${encodeURIComponent(id)}`}>Set up sending</Link></>
          : !shop.on.length ? <>No email series is on, so people who sign up hear nothing until you send a campaign. <Link href={href}>Turn one on</Link></>
            : good ? <>{once}, the welcome series follows{later.length ? `. Later, when it fits: ${list(later)}` : ""}. <Link href={href}>See series</Link></>
              : <>The welcome series is off, so nothing follows a sign-up straight away. On for later: {list(later)}. <Link href={href}>See series</Link></>}</span>
      </p>
    );
  })}</div>;
}
