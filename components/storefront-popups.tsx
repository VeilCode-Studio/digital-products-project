"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { PopupView } from "@/components/popup-view";
import { choosePopup, type PublicPopup } from "@/lib/popups-shared";
import { useStoreCart } from "@/components/catalog/store-cart";
import { useShipTo } from "@/components/storefront/delivery";
import { copyFor, destinationIn } from "@/lib/shipping-copy";
import { US_ONLY } from "@/lib/shipping-countries";

// Decides which live pop-up (if any) this visitor sees on this page, and when: after a delay, after
// scrolling, on leaving (exit intent) or straight away. Remembers what was shown in localStorage, so
// "once a day" and "once ever" hold across visits, and counts views and clicks.

const SEEN_KEY = "podstore-popups";
const VISIT_KEY = "podstore-visited";
const SESSION_KEY = "podstore-popups-session";

type Seen = Record<string, number>;
const read = <T,>(store: Storage | undefined, key: string, fallback: T): T => {
  try { const raw = store?.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
};
const ended = (popup: PublicPopup) => !!popup.endsAt && Date.parse(popup.endsAt) <= Date.now();
const write = (store: Storage | undefined, key: string, value: unknown) => { try { store?.setItem(key, JSON.stringify(value)); } catch {} };

function send(storeId: string, popupId: string, action: "view" | "click") {
  void fetch("/api/popups", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, storeId, popupId }) }).catch(() => {});
}

export function StorefrontPopups({ popups: all, storeId, storefrontId, base }: { popups: PublicPopup[]; storeId: string; storefrontId: string | null; base: string }) {
  const pathname = usePathname() ?? "/";
  const [shown, setShown] = useState<PublicPopup | null>(null);
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const cart = useStoreCart(), delivery = cart?.delivery ?? US_ONLY, shipTo = useShipTo(storeId, delivery);
  // "Free shipping on orders of $50 or more" is a US offer, so a shopper delivering elsewhere isn't shown it.
  const popups = useMemo(() => { const to = destinationIn(delivery, shipTo); return all.filter((p) => copyFor(p.content.heading, to) === p.content.heading); }, [all, delivery, shipTo]);
  const returning = useRef<boolean | null>(null);
  const productHrefs = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of popups) Object.assign(map, p.pageHrefs);
    return map;
  }, [popups]);

  // Return visits: first page view of the first visit counts as new.
  useEffect(() => {
    if (returning.current !== null) return;
    const visited = read<number | null>(typeof window === "undefined" ? undefined : localStorage, VISIT_KEY, null);
    returning.current = visited !== null && Date.now() - visited > 30 * 60_000;
    if (visited === null) write(localStorage, VISIT_KEY, Date.now());
  }, []);

  useEffect(() => {
    if (!popups.length || shown) return;
    const path = (base && pathname.startsWith(base) ? pathname.slice(base.length) : pathname) || "/";
    const relativeHrefs = Object.fromEntries(Object.entries(productHrefs).map(([id, href]) => [id, (base && href.startsWith(base) ? href.slice(base.length) : href).replace(/\/+$/, "")]));
    const seen = read<Seen>(localStorage, SEEN_KEY, {});
    const session = read<string[]>(sessionStorage, SESSION_KEY, []);
    const pick = choosePopup(popups.filter((p) => !closed.has(p.id) && !ended(p)), {
      path, mobile: window.matchMedia("(max-width: 768px)").matches, returning: !!returning.current, productHrefs: relativeHrefs,
      seen: (id) => ({ last: seen[id] ?? null, session: session.includes(id) }),
    });
    if (!pick) return;

    let done = false;
    const open = () => {
      if (done) return;
      done = true;
      cleanup();
      if (ended(pick)) return;
      setShown(pick);
      write(localStorage, SEEN_KEY, { ...read<Seen>(localStorage, SEEN_KEY, {}), [pick.id]: Date.now() });
      write(sessionStorage, SESSION_KEY, [...new Set([...read<string[]>(sessionStorage, SESSION_KEY, []), pick.id])]);
      send(storeId, pick.id, "view");
    };
    const { trigger, delaySeconds, scrollPercent } = pick.rules;
    const timers: number[] = [];
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (max <= 0 || (window.scrollY / max) * 100 >= scrollPercent) open();
    };
    const onLeave = (e: MouseEvent) => { if (e.clientY <= 0 && !e.relatedTarget) open(); };
    function cleanup() {
      timers.forEach((t) => clearTimeout(t));
      window.removeEventListener("scroll", onScroll);
      document.documentElement.removeEventListener("mouseleave", onLeave);
    }
    // Wait for the page to settle first, so a pop-up never competes with the store loading.
    const settle = 1200;
    if (trigger === "immediate") timers.push(window.setTimeout(open, settle));
    else if (trigger === "delay") timers.push(window.setTimeout(open, Math.max(settle, delaySeconds * 1000)));
    else if (trigger === "scroll") { window.addEventListener("scroll", onScroll, { passive: true }); timers.push(window.setTimeout(onScroll, settle)); }
    else {
      // Exit intent: the pointer leaving through the top on desktop; on touch screens, after 25 seconds.
      if (window.matchMedia("(hover: hover)").matches) timers.push(window.setTimeout(() => document.documentElement.addEventListener("mouseleave", onLeave), settle));
      else timers.push(window.setTimeout(open, 25_000));
    }
    return cleanup;
  }, [popups, pathname, base, shown, closed, productHrefs, storeId]);

  // An offer that runs out while it's on screen goes with it, since its code has just stopped working.
  useEffect(() => {
    if (!shown?.endsAt) return;
    const check = window.setInterval(() => {
      if (!ended(shown)) return;
      setClosed((c) => new Set(c).add(shown.id));
      setShown(null);
    }, 1000);
    return () => clearInterval(check);
  }, [shown]);

  if (!shown) return null;
  const close = () => { setClosed((c) => new Set(c).add(shown.id)); setShown(null); };
  async function signup(email: string, website: string) {
    const res = await fetch("/api/popups", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "signup", storeId, storefrontId, popupId: shown!.id, email, website }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || "Something went wrong. Please try again.");
    if (shown!.bagCode && typeof data?.code === "string") cart?.applyCode(data.code);
    return (data?.code as string | null) ?? null;
  }
  return <PopupView key={shown.id} popup={shown} onClose={close} onButton={() => send(storeId, shown.id, "click")} onSignup={signup} />;
}
