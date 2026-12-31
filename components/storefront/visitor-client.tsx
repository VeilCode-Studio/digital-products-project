"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname, useSelectedLayoutSegments } from "next/navigation";
import { joinChoices, PRIVACY_EVENT, siteKey, type SitePlace } from "@/lib/visitor";
import { choosePrivacy, currentChoice, startVisit, touchVisit, trackVisit, type VisitSite } from "./visit-client";

// A store's visitor side: counts the visit, asks first where the law wants that, and lets anyone change their mind.

function onChoice(changed: () => void) {
  window.addEventListener(PRIVACY_EVENT, changed);
  return () => window.removeEventListener(PRIVACY_EVENT, changed);
}
const useChoice = (key: string, ask: boolean, server: "yes" | "no" | null) => useSyncExternalStore(onChoice, () => currentChoice(key, ask), () => server);

/**
 * A storefront's visit counting, notice and ad pixels. They stand down on the pages of a product sold outside every
 * storefront (`ownPages`, lib/own-pages.ts): such a page can show inside the storefront's frame, but its visits, sales
 * and privacy answer belong to its own store, which counts and asks for itself.
 */
export function FrameVisitor({ ownPages, children }: { ownPages: string[]; children: React.ReactNode }) {
  const [kind, slug] = useSelectedLayoutSegments();
  return ownPages.includes(`${kind}/${slug}`) ? null : children;
}

export function VisitorTracker({ site, platform, name, ads, privacyHref, choice: server }: {
  site: VisitSite; platform: boolean; name: string;
  /** Ad companies this store uses, named in the question. */
  ads: string | null;
  privacyHref: string; choice: "yes" | "no" | null;
}) {
  const { storeId, storefrontId, ask, landing } = site;
  const path = usePathname();
  const choice = useChoice(siteKey(site), ask, server);
  useEffect(() => startVisit({ storeId, storefrontId, ask, landing }, platform), [storeId, storefrontId, ask, landing, platform]);
  useEffect(() => { touchVisit(); }, [path]);
  if (!ask || choice !== null) return null;
  return <Question place={{ storeId, storefrontId }} name={name} ads={ads} privacyHref={privacyHref} />;
}

function Question({ place, name, ads, privacyHref }: { place: SitePlace; name: string; ads: string | null; privacyHref: string }) {
  const [raised, setRaised] = useState(false);
  // Move up while a product page's buy bar is showing at the bottom of the screen, so it never covers the button.
  useEffect(() => {
    const check = () => setRaised([...document.querySelectorAll(".st-sticky-bar.visible, .vc-buybar[data-shown]")].some((bar) => bar.getClientRects().length > 0));
    let frame = 0;
    const later = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(check); };
    const watch = new MutationObserver(later);
    watch.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class", "data-shown"] });
    later();
    return () => { watch.disconnect(); cancelAnimationFrame(frame); };
  }, []);
  return (
    <section className="pv-ask" data-raised={raised || undefined} aria-label="Your privacy">
      <p>
        <strong>OK to count your visit?</strong>
        {name} would like to remember this visit and how you found the shop, to see what works{ads ? `, and let ${ads} measure its ads` : ""}. You can shop either way. <a href={privacyHref}>Privacy policy</a>
      </p>
      <div className="pv-actions">
        <button type="button" className="pv-button" onClick={() => choosePrivacy(place, "no")}>No thanks</button>
        <button type="button" className="pv-button" onClick={() => choosePrivacy(place, "yes")}>Agree</button>
      </div>
    </section>
  );
}

/** Counts a look at a product, on its own page. */
export function ProductViewed({ productId, storeId, storefrontId }: { productId: string } & SitePlace) {
  useEffect(() => { trackVisit("view", productId, { storeId, storefrontId }); }, [productId, storeId, storefrontId]);
  return null;
}

/**
 * Brings a shopper to the choices however they ask for them. The page is still arriving when the browser first looks
 * for the section, and a store on its own domain is built under another address, where the router adds "#choices" to
 * the end of the address again instead of going there. So the section does it for itself.
 */
function useLandHere() {
  useEffect(() => {
    let settle = () => {};
    const land = () => {
      settle();
      const section = document.getElementById("choices");
      if (!section) return;
      const go = () => section.scrollIntoView({ block: "start", behavior: "instant" });
      go(); section.focus({ preventScroll: true });
      // Photos and fonts still loading move it: stay with it for a moment, unless the shopper scrolls away.
      const moved = new ResizeObserver(go), stops = ["wheel", "touchstart", "pointerdown", "keydown"];
      const timer = setTimeout(() => settle(), 2_500);
      settle = () => { clearTimeout(timer); moved.disconnect(); for (const name of stops) window.removeEventListener(name, settle); settle = () => {}; };
      moved.observe(document.body);
      for (const name of stops) window.addEventListener(name, settle, { passive: true });
    };
    const arrive = () => {
      if (!window.location.hash.startsWith("#choices")) return;
      if (window.location.hash !== "#choices") window.history.replaceState(window.history.state, "", "#choices");
      land();
    };
    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.target || link.origin !== window.location.origin || link.pathname !== window.location.pathname || link.hash !== "#choices") return;
      event.preventDefault();
      if (window.location.hash !== "#choices") window.history.pushState(window.history.state, "", "#choices");
      land();
    };
    arrive();
    window.addEventListener("click", click, true);
    window.addEventListener("hashchange", arrive);
    return () => { settle(); window.removeEventListener("click", click, true); window.removeEventListener("hashchange", arrive); };
  }, []);
}

/** "Your privacy choices", on every store's privacy page. */
export function PrivacyChoicesControl({ place, also = place, ask, ads, choice: server }: {
  place: SitePlace;
  /** A second store this page answers for: the workspace's products outside its storefronts. */
  also?: SitePlace;
  ask: boolean; ads: string | null; choice: "yes" | "no" | null;
}) {
  useLandHere();
  const choice = joinChoices(useChoice(siteKey(place), ask, server), useChoice(siteKey(also), ask, server));
  const signal = useSyncExternalStore(() => () => {}, () => navigator.globalPrivacyControl === true, () => false);
  const on = choice === "yes" || (choice === null && !ask);
  const sharing = ads && !signal ? `, and ${ads} can measure this store's ads` : "";
  const choose = (answer: "yes" | "no") => {
    choosePrivacy(place, answer);
    if (siteKey(also) !== siteKey(place)) choosePrivacy(also, answer);
    // Ad tools already on this page only go away with a fresh one.
    if (ads) window.location.reload();
  };
  return (
    <div className="pv-choices">
      <p className="pv-status" role="status">{on ? `We count your visits${sharing}.` : choice === "no" ? `We don't count your visits${ads ? " or share them for advertising" : ""}.` : "You haven't answered yet, so we don't remember your visits."}</p>
      {ads && signal && <p>Your browser is sending a Global Privacy Control signal, so we don&apos;t share your information for advertising, whatever you choose here.</p>}
      <div className="pv-actions">
        {on || choice === null ? <button type="button" className="pv-button" onClick={() => choose("no")}>{on ? "Stop counting my visits" : "No thanks"}</button> : null}
        {!on ? <button type="button" className="pv-button" onClick={() => choose("yes")}>{choice === null ? "Agree" : "Allow it again"}</button> : null}
      </div>
    </div>
  );
}
