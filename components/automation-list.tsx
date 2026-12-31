"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CircleAlert, Store, TriangleAlert } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { SERIES_ICONS } from "@/components/automations-view";
import { CREDIT_DAYS, describeDelay, formatRevenue, SERIES, type SenderStatus, type SeriesKey } from "@/lib/email-automations-shared";
import type { SeriesSummary } from "@/lib/email-automations";

export type AutomationListData = {
  shop: string; shops: { id: string; name: string }[]; series: SeriesSummary[]; hasDomain: boolean; service: "off" | "waiting" | "live";
  sender: { name: string; address: string; status: SenderStatus } | null;
};

/** Every series of one shop: who it reaches, whether it is on, and what it has brought in. */
export function AutomationList({ data }: { data: AutomationListData }) {
  const router = useRouter();
  const [on, setOn] = useState<Partial<Record<SeriesKey, boolean>>>({});
  const [ask, setAsk] = useState<{ series: SeriesSummary; on: boolean } | null>(null);
  const [pending, setPending] = useState<SeriesKey | null>(null);
  const { sender } = data, canSend = sender?.status === "verified" && data.service === "live";
  const editor = (series: SeriesKey, activate = false) => `/admin/automations?shop=${encodeURIComponent(data.shop)}&series=${series}${activate ? "&activate=1" : ""}`;
  const senderHref = sender || data.hasDomain ? `/admin/email-sender?shop=${encodeURIComponent(data.shop)}` : "/admin/domains";

  const flip = (item: SeriesSummary, next: boolean) => {
    // Unread drafts, anything unfinished and win back's waiting list are looked at first.
    if (next && (!item.saved || item.problem || !canSend || item.series === "win_back")) router.push(editor(item.series, true));
    else setAsk({ series: item, on: next });
  };
  const change = async ({ series: item, on: next }: { series: SeriesSummary; on: boolean }) => {
    setPending(item.series);
    try {
      const response = await fetch("/api/admin/automations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "switch", shop: data.shop, series: item.series, enabled: next }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Something went wrong. Please try again.");
      setOn((all) => ({ ...all, [item.series]: next }));
      toast.success(`${SERIES[item.series].name} is ${next ? "on" : "off"}`, { description: next ? "It starts for people from now on." : "Nobody gets another of its emails until you turn it on again." });
      router.refresh();
    } catch (error) { toast.error((error as Error).message); }
    setPending(null);
  };

  return (
    <div className="wa-page">
      <div className="wa-top">
        <div className="wa-title">
          <h1>Email automations</h1>
          <Select items={data.shops.map((s) => ({ value: s.id, label: s.name }))} value={data.shop} onValueChange={(shop) => { if (shop && shop !== data.shop) router.push(`/admin/automations?shop=${encodeURIComponent(String(shop))}`); }}>
            <SelectTrigger className="wa-shop" aria-label="Store"><Store size={17} aria-hidden="true" /><SelectValue /></SelectTrigger>
            <SelectContent>{data.shops.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <p className="wa-from">Four series, each with drafts ready to edit. Nothing is sent until you turn one on.</p>
        {!canSend && <div className="wa-banner" role="status"><CircleAlert size={18} aria-hidden="true" />
          <span>{sender?.status === "paused" ? "Sending is paused for this shop, so none of these go out." : data.service !== "live" ? "Sending is awaiting platform approval. You can write and save every series now." : "This shop needs its own verified address before any of these can go out. You can write and save them now."}</span>
          {(sender?.status !== "verified") && <Link href={senderHref}>{sender?.status === "paused" ? "See why" : "Set up sending"}</Link>}</div>}
      </div>
      <ul className="wl-list">
        {data.series.map((item) => {
          const about = SERIES[item.series], Icon = SERIES_ICONS[item.series], enabled = on[item.series] ?? item.enabled, count = item.delays.length, results = item.results;
          return (
            <li key={item.series} aria-labelledby={`wl-${item.series}`}>
              <span className="wl-icon" aria-hidden="true"><Icon size={20} /></span>
              <div className="wl-about">
                <h2 id={`wl-${item.series}`}><Link href={editor(item.series)}>{about.name}</Link><span className={`wa-badge${enabled ? (canSend ? " is-live" : " is-hold") : ""}`}>{enabled ? (canSend ? "On" : "On hold") : item.saved ? "Off" : "Draft ready"}</span></h2>
                <p>{about.who}</p>
                <p className="wl-when">{count ? `${count} ${count === 1 ? "email" : "emails"}, the first ${describeDelay(item.delays[0], true, item.series).toLowerCase()}` : "No emails yet"}{item.series === "win_back" ? `. Quiet means ${item.quietDays} days without an order` : ""}{item.active ? `. ${item.active} partway through` : ""}</p>
                {item.problem && item.saved && <p className="wl-problem"><TriangleAlert size={14} aria-hidden="true" />{item.problem}</p>}
              </div>
              <dl className="wl-results">
                <div><dt>Sent</dt><dd>{results.sent}</dd></div>
                <div><dt>Clicked</dt><dd>{results.clicked}</dd></div>
                <div><dt>Orders</dt><dd>{results.orders}</dd></div>
                <div><dt>Revenue</dt><dd>{results.orders ? formatRevenue(results.revenue) : "–"}</dd></div>
                <div><dt>Unsubscribed</dt><dd>{results.unsubscribed}</dd></div>
              </dl>
              <div className="wl-actions">
                <Switch checked={enabled} disabled={pending === item.series} onCheckedChange={(next) => flip(item, next)} aria-label={`${about.name} series`} />
                <Link className="button secondary" href={editor(item.series)}>{item.saved ? "Edit" : "Review draft"}</Link>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="wl-foot">Orders count when they&apos;re placed within {CREDIT_DAYS} days of clicking an email, less anything refunded. Some mail apps open links by themselves, so clicks can run a little high. Nobody gets more than one marketing email in 24 hours from this shop, campaigns included.</p>

      <AlertDialog open={!!ask} onOpenChange={(open) => !open && setAsk(null)}>
        <AlertDialogContent className="confirm-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>{ask && `Turn ${ask.on ? "on" : "off"} ${SERIES[ask.series.series].name.toLowerCase()}?`}</AlertDialogTitle>
            <AlertDialogDescription>{ask?.on ? `${ask.series.delays.length === 1 ? "Its email goes" : `Its ${ask.series.delays.length} emails go`} out by themselves from now on. ${SERIES[ask.series.series].who}` : "Nobody gets another of its emails until you turn it on again. Anyone partway through carries on from where they were."}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="button secondary">Cancel</AlertDialogCancel>
            <AlertDialogAction className={`button ${ask?.on ? "primary" : "danger"}`} onClick={() => { if (ask) void change(ask); setAsk(null); }}>{ask?.on ? "Turn on" : "Turn off"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
