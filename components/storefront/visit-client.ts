// Counts a visit to a store, in the shopper's browser (lib/visits.ts has the server side). It starts after the page
// has loaded, never delays a click, and any failure is dropped: a store works the same without it.
import { arrivalFrom, arrivalFromCookie, ARRIVAL_COOKIE, ARRIVAL_MAX_AGE, sameArrival, type Arrival } from "@/lib/arrival";
import { CHOICE_MAX_AGE, choiceFrom, cookieValue, LEGACY_OPT_OUT, mayRemember, PRIVACY_EVENT, siteKey, VISIT_MINUTES, visitorCookies, type SitePlace, type VisitorChoice } from "@/lib/visitor";

export type VisitSite = SitePlace & {
  /** The visitor is somewhere we ask before remembering anything (lib/visitor.ts), or we can't tell where. */
  ask: boolean;
  /** This page was opened from outside the store, not from another of its pages. */
  landing: boolean;
};
type Step = "view" | "bag";

let site: VisitSite | null = null;
/** Where this visitor came from, held in memory until it may be remembered. */
let arrival: Arrival | null = null;
/** Read once per page load: moving between pages keeps the first page's referrer, which isn't a new arrival. */
let arrivalRead = false;
let started = false, plainSent = false;
let timer: number | undefined;
/** Products seen or added since the last send. Product pages report before the store around them is set up. */
let waiting: { key: string | null; step: Step; productId: string }[] = [];

const secure = () => (window.location.protocol === "https:" ? "; Secure" : "");
const setCookie = (name: string, value: string, seconds: number) => { document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${seconds}; Path=/; SameSite=Lax${secure()}`; };
const forget = (name: string) => { document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax${secure()}`; };

/** A browser asking not to be tracked is taken as a no where we'd otherwise have to ask. */
export function currentChoice(key: string, ask: boolean): VisitorChoice | null {
  return choiceFrom(document.cookie, key) ?? (ask && navigator.globalPrivacyControl === true ? "no" : null);
}
const allowed = () => !!site && mayRemember(currentChoice(siteKey(site), site.ask), site.ask);

/** Back from paying: this page belongs to the visit that left, so it never begins one. */
const returning = () => /\/(thank-you|cancel|order)\/?$/.test(window.location.pathname) || new URLSearchParams(window.location.search).has("checkout");

/** The visit's id: the one going on, or a new one. Every call starts its 30 quiet minutes again. */
function visitId(fresh = false): string | null {
  if (!site) return null;
  const name = visitorCookies(siteKey(site)).visit;
  const going = fresh ? null : cookieValue(document.cookie, name);
  if (!going && returning()) return null;
  const id = going ?? crypto.randomUUID();
  setCookie(name, id, VISIT_MINUTES * 60);
  return id;
}

/** Remembers a new arrival for 30 days. Coming from somewhere new also begins a new visit, so each keeps one source. */
function rememberArrival() {
  if (!site || !arrival || returning()) return;
  const { arrival: name } = visitorCookies(siteKey(site));
  if (sameArrival(arrivalFromCookie(document.cookie, name), arrival)) return;
  setCookie(name, JSON.stringify(arrival), ARRIVAL_MAX_AGE);
  visitId(true);
}

function post(body: Record<string, unknown>) {
  return fetch("/api/visit", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then((response) => { if (!response.ok) throw new Error(); });
}

function flush() {
  window.clearTimeout(timer);
  timer = undefined;
  if (!started || !site || !allowed()) return;
  const key = siteKey(site), visit = visitId();
  if (!visit) return;
  const mine = waiting.filter((item) => item.key === null || item.key === key);
  waiting = waiting.filter((item) => !mine.includes(item));
  const of = (step: Step) => [...new Set(mine.filter((item) => item.step === step).map((item) => item.productId))].slice(0, 40);
  const { storeId, storefrontId } = site;
  // Anything lost to a bad connection goes with the next thing they do; nothing retries on its own.
  post({ visit, storeId, storefrontId, viewed: of("view"), added: of("bag") }).catch(() => { waiting = [...mine, ...waiting].slice(0, 80); });
}
const soon = () => { if (started) { window.clearTimeout(timer); timer = window.setTimeout(flush, 400); } };

/** Reports that a product was looked at, or put in the bag or bought. `place` is the store its page belongs to. */
export function trackVisit(step: Step, productId: string, place?: SitePlace) {
  if (typeof window === "undefined" || waiting.length >= 80) return;
  waiting.push({ key: place ? siteKey(place) : null, step, productId });
  soon();
}

/** Called as a checkout starts: makes sure the visit it belongs to is still going, and sends what's waiting. */
export function continueVisit() {
  try { if (started && allowed()) flush(); } catch { /* A sale never depends on counting. */ }
}

/** One arrival we may not remember: counted for the day, with nothing about the visitor (record_plain_arrival). */
function countPlainArrival() {
  if (!site || !started || plainSent || !site.landing || !site.ask || allowed() || returning()) return;
  const [navigation] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  if (navigation && navigation.type !== "navigate") return;
  plainSent = true;
  const { storeId, storefrontId } = site;
  post({ plain: true, storeId, storefrontId }).catch(() => {});
}

/** The visitor answered. Yes begins their visit; no forgets everything this store remembered about them. */
export function choosePrivacy(place: SitePlace, choice: VisitorChoice) {
  const cookies = visitorCookies(siteKey(place));
  setCookie(cookies.choice, choice, CHOICE_MAX_AGE);
  if (choice === "yes") {
    forget(LEGACY_OPT_OUT);
    rememberArrival();
    window.dispatchEvent(new CustomEvent(PRIVACY_EVENT, { detail: "yes" }));
    flush();
  } else {
    for (const name of [cookies.arrival, cookies.visit, "st_ttclid", "_ttp", "_fbc", "_fbp", "_epik"]) forget(name);
    // A store on its own domain may still hold the cookie from before each store had its own.
    forget(ARRIVAL_COOKIE);
    waiting = [];
    window.dispatchEvent(new CustomEvent(PRIVACY_EVENT, { detail: "no" }));
    countPlainArrival();
  }
}

/** Keeps the visit going as the shopper moves between pages. */
export function touchVisit() { if (started && allowed()) flush(); }

/** Sets up counting for the store on screen. Returns what stops it. */
export function startVisit(next: VisitSite, platform: boolean) {
  // Automated browsers and pages shown inside another (the store editor, previews) aren't visitors.
  if (navigator.webdriver || window.top !== window.self) return () => {};
  if (site && siteKey(site) !== siteKey(next)) { started = false; plainSent = false; arrival = null; }
  site = next;
  // The cookie every store shared on PodStore's address mixed their visitors' sources. It is no longer read there.
  if (platform) forget(ARRIVAL_COOKIE);

  let stopped = false;
  const begin = () => {
    if (stopped || started) return;
    started = true;
    if (allowed()) flush();
    else if (site && currentChoice(siteKey(site), site.ask) === "no") countPlainArrival();
  };
  const whenIdle = () => { if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(begin, { timeout: 2000 }); else window.setTimeout(begin, 200); };
  const whenLoaded = () => { if (document.readyState === "complete") whenIdle(); else window.addEventListener("load", whenIdle, { once: true }); };
  const whenSeen = () => {
    if (document.visibilityState === "visible") { document.removeEventListener("visibilitychange", whenSeen); whenLoaded(); }
  };
  // A page the browser prepared in advance, or opened behind another tab, counts once someone sees it.
  const open = () => {
    if (stopped) return;
    if (!arrivalRead) arrival = arrivalFrom(window.location.search, document.referrer, window.location.hostname);
    arrivalRead = true;
    if (allowed()) rememberArrival();
    document.addEventListener("visibilitychange", whenSeen);
    whenSeen();
  };
  const page = document as Document & { prerendering?: boolean };
  if (page.prerendering) document.addEventListener("prerenderingchange", open, { once: true }); else open();

  const leaving = () => { if (allowed()) { if (timer !== undefined) flush(); } else countPlainArrival(); };
  window.addEventListener("pagehide", leaving);
  return () => {
    stopped = true;
    window.removeEventListener("pagehide", leaving);
    window.removeEventListener("load", whenIdle);
    document.removeEventListener("visibilitychange", whenSeen);
    document.removeEventListener("prerenderingchange", open);
  };
}
