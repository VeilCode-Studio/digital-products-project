// Pop-up campaigns: the shapes, templates and rules shared by the dashboard, the storefront and assistants.
// Pure and client-safe; lib/popups.ts stores and serves them.

import { FREE_SHIPPING_TOKEN } from "./free-shipping";
import { parseReviewRef, type PlacedReview, type ReviewRef } from "./review-refs";

export const POPUP_LAYOUTS = ["modal", "slide", "fullscreen", "bar"] as const;
export const POPUP_POSITIONS = ["center", "bottom-right", "bottom-left", "top", "bottom"] as const;
export const POPUP_THEMES = ["brand", "midnight", "festive", "blush", "cream", "custom"] as const;
export const POPUP_IMAGE_PLACEMENTS = ["side", "top", "background"] as const;
export const POPUP_OFFERS = ["none", "code", "email"] as const;
export const POPUP_DECORATIONS = ["none", "snow", "confetti", "sparkle", "stripes"] as const;
export const POPUP_TRIGGERS = ["immediate", "delay", "scroll", "exit"] as const;
export const POPUP_PAGES = ["all", "home", "products", "selected"] as const;
export const POPUP_VISITORS = ["all", "new", "returning"] as const;
export const POPUP_FREQUENCIES = ["once", "day", "session"] as const;
export const POPUP_DEVICES = ["all", "desktop", "mobile"] as const;
export const POPUP_STATUSES = ["draft", "live", "paused"] as const;

export type PopupLayout = (typeof POPUP_LAYOUTS)[number];
export type PopupTheme = (typeof POPUP_THEMES)[number];
export type PopupStatus = (typeof POPUP_STATUSES)[number];

export type PopupContent = {
  layout: PopupLayout;
  /** modal/fullscreen: center; slide: bottom-right or bottom-left; bar: top or bottom. */
  position: (typeof POPUP_POSITIONS)[number];
  theme: PopupTheme;
  /** Only for the custom theme. */
  colors: { background: string; text: string; accent: string };
  /** A path in the storefront bucket (uploaded from the dashboard), or null. */
  imagePath: string | null;
  imagePlacement: (typeof POPUP_IMAGE_PLACEMENTS)[number];
  eyebrow: string;
  heading: string;
  body: string;
  buttonLabel: string;
  /** shop, home, product:<id>, collection:<id>, a /path on the storefront, or an https:// link. */
  buttonTarget: string;
  dismissLabel: string;
  /** none; code: show the discount code with a copy button; email: reveal the code after an email sign-up. */
  offer: (typeof POPUP_OFFERS)[number];
  emailPlaceholder: string;
  successHeading: string;
  successBody: string;
  /** Counts down to the campaign's end date. */
  countdown: boolean;
  /** A product shown as a small card, by id. */
  productId: string | null;
  /** A buyer's published review shown as a card (lib/review-refs.ts). Not in the bar. */
  review?: ReviewRef | null;
  decoration: (typeof POPUP_DECORATIONS)[number];
};

export type PopupRules = {
  trigger: (typeof POPUP_TRIGGERS)[number];
  delaySeconds: number;
  scrollPercent: number;
  pages: (typeof POPUP_PAGES)[number];
  /** For pages = selected: product ids. */
  productIds: string[];
  visitors: (typeof POPUP_VISITORS)[number];
  frequency: (typeof POPUP_FREQUENCIES)[number];
  devices: (typeof POPUP_DEVICES)[number];
};

export type PopupCampaign = {
  id: string;
  store_id: string;
  name: string;
  template: string;
  status: PopupStatus;
  storefront_ids: string[];
  starts_at: string | null;
  ends_at: string | null;
  priority: number;
  content: PopupContent;
  rules: PopupRules;
  discount_code: string | null;
  /** The sale it belongs to (lib/sales.ts), which decides its dates, code and storefront. */
  sale_id?: string | null;
  views: number;
  clicks: number;
  signups: number;
  created_by: "owner" | "assistant";
  created_at: string;
  updated_at: string;
};

/** What a storefront receives: never the code of an email offer (that comes back after the sign-up). */
export type PublicPopup = {
  id: string;
  priority: number;
  endsAt: string | null;
  content: PopupContent;
  rules: PopupRules;
  /** The discount code for a code offer. Never set for an email offer: that code comes back after the sign-up. */
  code: string | null;
  /** The code is checked in the bag (lib/bag-codes.ts), so it can be put there for the shopper. */
  bagCode?: boolean;
  imageUrl: string | null;
  product: { name: string; href: string; image: string | null; price: number | null; currency: string } | null;
  /** The buyer's review it shows, while that may be used on this storefront. */
  review?: (PlacedReview & { href: string }) | null;
  buttonHref: string | null;
  /** For pages = selected: each chosen product's page link. */
  pageHrefs: Record<string, string>;
};

export const DEFAULT_CONTENT: PopupContent = {
  layout: "modal", position: "center", theme: "brand", colors: { background: "#ffffff", text: "#111111", accent: "#111111" },
  imagePath: null, imagePlacement: "side", eyebrow: "", heading: "", body: "", buttonLabel: "Shop now", buttonTarget: "shop",
  dismissLabel: "No thanks", offer: "none", emailPlaceholder: "Your email", successHeading: "You're in!",
  successBody: "Use this code at checkout. We've also sent you an email to confirm your sign-up.", countdown: false,
  productId: null, review: null, decoration: "none",
};

export const DEFAULT_RULES: PopupRules = {
  trigger: "delay", delaySeconds: 5, scrollPercent: 40, pages: "all", productIds: [], visitors: "all", frequency: "day", devices: "all",
};

export type PopupTemplate = {
  key: string;
  name: string;
  /** One line for the template card. */
  description: string;
  /** The name a new campaign starts with. */
  campaignName: string;
  /** Suggested length in days from today; null runs until switched off. */
  days: number | null;
  /** A seasonal end (month, day; UTC midnight) used instead of days while it is still ahead, e.g. Christmas ends on the 26th. */
  seasonEnd?: [month: number, day: number];
  content: Partial<PopupContent>;
  rules: Partial<PopupRules>;
};

export const POPUP_TEMPLATES: PopupTemplate[] = [
  {
    key: "black_friday", name: "Black Friday", description: "Bold black takeover with a code and a countdown.", campaignName: "Black Friday sale", days: 4,
    content: { layout: "modal", theme: "midnight", decoration: "stripes", eyebrow: "BLACK FRIDAY", heading: "Our biggest sale of the year", body: "Take 25% off everything until Monday. No exclusions.", offer: "code", buttonLabel: "Shop the sale", countdown: true, dismissLabel: "Maybe later" },
    rules: { trigger: "delay", delaySeconds: 3, frequency: "day" },
  },
  {
    key: "christmas", name: "Christmas", description: "Festive green and red with falling snow.", campaignName: "Christmas offer", days: 21, seasonEnd: [12, 26],
    content: { layout: "modal", theme: "festive", decoration: "snow", eyebrow: "HAPPY HOLIDAYS", heading: "Gifts they'll love, 15% off", body: "Treat everyone on your list, and yourself. Use the code at checkout.", offer: "code", buttonLabel: "Shop gifts", countdown: false },
    rules: { trigger: "delay", delaySeconds: 4, frequency: "day" },
  },
  {
    key: "signup_offer", name: "Sign-up offer", description: "Grow your list: the code appears after they sign up.", campaignName: "10% off for signing up", days: null,
    content: { layout: "modal", theme: "brand", eyebrow: "WELCOME", heading: "Get 10% off your first order", body: "Join our list for new arrivals and members-only offers.", offer: "email", buttonLabel: "Get my code", dismissLabel: "No thanks" },
    rules: { trigger: "delay", delaySeconds: 8, visitors: "new", frequency: "once" },
  },
  {
    key: "exit_offer", name: "Exit offer", description: "A last-chance offer when a shopper is about to leave.", campaignName: "Before you go", days: null,
    content: { layout: "modal", theme: "cream", eyebrow: "WAIT, BEFORE YOU GO", heading: "Here's 10% off to stay", body: "Use it on anything in the store today.", offer: "code", buttonLabel: "Keep shopping", dismissLabel: "I'll pass" },
    rules: { trigger: "exit", frequency: "day" },
  },
  {
    key: "flash_sale", name: "Flash sale", description: "A corner slide-in with a live countdown.", campaignName: "Flash sale", days: 1,
    content: { layout: "slide", position: "bottom-right", theme: "blush", decoration: "sparkle", eyebrow: "FLASH SALE", heading: "20% off for the next 24 hours", body: "When the timer ends, so does the deal.", offer: "code", buttonLabel: "Shop now", countdown: true },
    rules: { trigger: "delay", delaySeconds: 6, frequency: "session" },
  },
  {
    key: "new_arrivals", name: "New arrivals", description: "Show off a new product with its photo and price.", campaignName: "New arrivals", days: 14,
    content: { layout: "slide", position: "bottom-left", theme: "brand", eyebrow: "JUST LANDED", heading: "Meet our newest piece", body: "Fresh in this week, and selling fast.", offer: "none", buttonLabel: "Take a look" },
    rules: { trigger: "scroll", scrollPercent: 35, frequency: "day" },
  },
  {
    key: "free_shipping", name: "Free shipping", description: "A slim bar across the top of every page.", campaignName: "Free shipping", days: null,
    content: { layout: "bar", position: "top", theme: "brand", heading: `Free shipping on ${FREE_SHIPPING_TOKEN}`, body: "", offer: "none", buttonLabel: "Shop now", dismissLabel: "" },
    rules: { trigger: "immediate", frequency: "session" },
  },
  {
    key: "announcement", name: "Announcement", description: "Plain news: a launch, a restock or holiday hours.", campaignName: "Announcement", days: 7,
    content: { layout: "modal", theme: "brand", eyebrow: "NEWS", heading: "Something new is here", body: "Tell your shoppers what's happening in a sentence or two.", offer: "none", buttonLabel: "Find out more" },
    rules: { trigger: "delay", delaySeconds: 5, frequency: "once" },
  },
];

export const templateFor = (key: string) => POPUP_TEMPLATES.find((t) => t.key === key) ?? null;

/** Fills a template in, ready to save as a draft or show in the editor. */
export function fromTemplate(key: string, now = Date.now()) {
  const template = templateFor(key);
  const content = { ...DEFAULT_CONTENT, ...template?.content };
  const rules = { ...DEFAULT_RULES, ...template?.rules };
  const startsAt = new Date(now);
  const season = template?.seasonEnd ? Date.UTC(new Date(now).getUTCFullYear(), template.seasonEnd[0] - 1, template.seasonEnd[1]) : NaN;
  // A season that ends within a day (or has passed) falls back to the suggested length.
  const endsAt = season > now + 86_400_000 ? new Date(season) : template?.days ? new Date(now + template.days * 86_400_000) : null;
  return { name: template?.campaignName ?? "New pop-up", template: template?.key ?? "custom", content, rules, startsAt: startsAt.toISOString(), endsAt: endsAt?.toISOString() ?? null };
}

export type ThemeColors = { background: string; text: string; muted: string; accent: string; onAccent: string; border: string };

/** Each theme's colours; "brand" uses the storefront's own look (its CSS variables). */
export function themeColors(content: Pick<PopupContent, "theme" | "colors">): ThemeColors {
  switch (content.theme) {
    case "midnight": return { background: "#0a0a0b", text: "#ffffff", muted: "#a1a1aa", accent: "#ffd60a", onAccent: "#0a0a0b", border: "#27272a" };
    case "festive": return { background: "#0f3d2e", text: "#fdf6ec", muted: "#cfe3d6", accent: "#d7263d", onAccent: "#ffffff", border: "#1d5a45" };
    case "blush": return { background: "#fff1ee", text: "#3b1d1a", muted: "#8a5a54", accent: "#e0525d", onAccent: "#ffffff", border: "#f6d3cd" };
    case "cream": return { background: "#f7f1e6", text: "#2b241c", muted: "#6f6455", accent: "#2b241c", onAccent: "#f7f1e6", border: "#e6dccb" };
    case "custom": {
      const { background, text, accent } = content.colors;
      return { background, text, muted: text, accent, onAccent: readableOn(accent), border: text + "22" };
    }
    default: return { background: "var(--site-surface, #ffffff)", text: "var(--site-text, #111111)", muted: "var(--site-muted, #555555)", accent: "var(--site-accent, #111111)", onAccent: "var(--site-on-accent, #ffffff)", border: "color-mix(in srgb, var(--site-text, #111) 12%, transparent)" };
  }
}

/** Black or white, whichever reads better on a #rrggbb colour. */
export function readableOn(hex: string) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#ffffff";
  const n = parseInt(m[1], 16), [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#111111" : "#ffffff";
}

// ---------- Validation ----------

const pick = <T extends readonly string[]>(list: T, value: unknown, fallback: T[number]): T[number] =>
  typeof value === "string" && (list as readonly string[]).includes(value) ? value : fallback;
const text = (value: unknown, max: number, fallback = "") => typeof value === "string" ? value.replace(/\s+/g, (s) => (s.includes("\n") ? "\n" : " ")).trim().slice(0, max) : fallback;
const hex = (value: unknown, fallback: string) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
const int = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};
const ID = /^[0-9a-f-]{36}$/i;

/** Where a button may point: storefront targets, a /path, or an https:// link. */
export function validTarget(value: unknown) {
  if (typeof value !== "string") return "shop";
  const v = value.trim();
  if (v === "shop" || v === "home") return v;
  if (/^(product|collection|page):[0-9a-z-]{1,64}$/i.test(v)) return v;
  if (/^\/[^\s/][^\s]{0,300}$/.test(v) || v === "/") return v;
  if (/^https:\/\/[^\s]{3,500}$/.test(v)) return v;
  return "shop";
}

export function normalizeContent(raw: unknown): PopupContent {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const layout = pick(POPUP_LAYOUTS, r.layout, DEFAULT_CONTENT.layout);
  const allowed = layout === "slide" ? ["bottom-right", "bottom-left"] : layout === "bar" ? ["top", "bottom"] : ["center"];
  const position = typeof r.position === "string" && allowed.includes(r.position) ? (r.position as PopupContent["position"]) : (allowed[0] as PopupContent["position"]);
  const colors = (r.colors && typeof r.colors === "object" ? r.colors : {}) as Record<string, unknown>;
  const imagePath = typeof r.imagePath === "string" && /^[0-9a-f-]{36}\/site\/[0-9a-f-]{36}\.(jpg|png|webp|avif)$/i.test(r.imagePath) ? r.imagePath : null;
  return {
    layout, position,
    theme: pick(POPUP_THEMES, r.theme, DEFAULT_CONTENT.theme),
    colors: { background: hex(colors.background, DEFAULT_CONTENT.colors.background), text: hex(colors.text, DEFAULT_CONTENT.colors.text), accent: hex(colors.accent, DEFAULT_CONTENT.colors.accent) },
    imagePath,
    imagePlacement: pick(POPUP_IMAGE_PLACEMENTS, r.imagePlacement, DEFAULT_CONTENT.imagePlacement),
    eyebrow: text(r.eyebrow, 40),
    heading: text(r.heading, 120),
    body: text(r.body, 400),
    buttonLabel: text(r.buttonLabel, 40),
    buttonTarget: validTarget(r.buttonTarget),
    dismissLabel: text(r.dismissLabel, 40),
    offer: pick(POPUP_OFFERS, r.offer, DEFAULT_CONTENT.offer),
    emailPlaceholder: text(r.emailPlaceholder, 40, DEFAULT_CONTENT.emailPlaceholder) || DEFAULT_CONTENT.emailPlaceholder,
    successHeading: text(r.successHeading, 80, DEFAULT_CONTENT.successHeading) || DEFAULT_CONTENT.successHeading,
    successBody: text(r.successBody, 300, DEFAULT_CONTENT.successBody),
    countdown: r.countdown === true,
    productId: typeof r.productId === "string" && ID.test(r.productId) ? r.productId.toLowerCase() : null,
    review: parseReviewRef(r.review),
    decoration: pick(POPUP_DECORATIONS, r.decoration, DEFAULT_CONTENT.decoration),
  };
}

export function normalizeRules(raw: unknown): PopupRules {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    trigger: pick(POPUP_TRIGGERS, r.trigger, DEFAULT_RULES.trigger),
    delaySeconds: int(r.delaySeconds, 0, 120, DEFAULT_RULES.delaySeconds),
    scrollPercent: int(r.scrollPercent, 5, 100, DEFAULT_RULES.scrollPercent),
    pages: pick(POPUP_PAGES, r.pages, DEFAULT_RULES.pages),
    productIds: Array.isArray(r.productIds) ? [...new Set(r.productIds.filter((id): id is string => typeof id === "string" && ID.test(id)).map((id) => id.toLowerCase()))].slice(0, 50) : [],
    visitors: pick(POPUP_VISITORS, r.visitors, DEFAULT_RULES.visitors),
    frequency: pick(POPUP_FREQUENCIES, r.frequency, DEFAULT_RULES.frequency),
    devices: pick(POPUP_DEVICES, r.devices, DEFAULT_RULES.devices),
  };
}

/** Whether a pop-up's words name the store's free-shipping amount. */
export const namesFreeShipping = (c: Pick<PopupContent, "eyebrow" | "heading" | "body">) => [c.eyebrow, c.heading, c.body].some((part) => part.includes(FREE_SHIPPING_TOKEN));
/** The words with the store's real free-shipping amount in them. */
export function withFreeShipping(c: PopupContent, words: string): PopupContent {
  const fill = (part: string) => part.replaceAll(FREE_SHIPPING_TOKEN, words);
  return { ...c, eyebrow: fill(c.eyebrow), heading: fill(c.heading), body: fill(c.body) };
}

/** Problems that keep a campaign from going live (a draft may still be saved with them). */
export function liveProblems(c: Pick<PopupCampaign, "content" | "discount_code" | "ends_at" | "starts_at">, now = Date.now()) {
  const problems: string[] = [];
  if (!c.content.heading) problems.push("Add a heading.");
  if (c.content.offer === "code" && !c.discount_code) problems.push("Choose the discount code this pop-up shows.");
  if (c.content.countdown && !c.ends_at) problems.push("A countdown needs an end date.");
  if (c.ends_at && Date.parse(c.ends_at) <= now) problems.push("The end date has passed. Pick a later one.");
  return problems;
}

// ---------- When it shows ----------

/** Live and inside its dates. */
export function campaignRunning(c: Pick<PopupCampaign, "status" | "starts_at" | "ends_at">, now = Date.now()) {
  return c.status === "live" && (!c.starts_at || Date.parse(c.starts_at) <= now) && (!c.ends_at || Date.parse(c.ends_at) > now);
}

/** "Scheduled", "Running", "Ended"… for the dashboard. */
export function campaignState(c: Pick<PopupCampaign, "status" | "starts_at" | "ends_at">, now = Date.now()) {
  if (c.status === "draft") return "Draft";
  if (c.status === "paused") return "Paused";
  if (c.ends_at && Date.parse(c.ends_at) <= now) return "Ended";
  if (c.starts_at && Date.parse(c.starts_at) > now) return "Scheduled";
  return "Running";
}

/** Pages a pop-up never covers: order status, thank-you and legal pages. */
const QUIET = /\/(order|thank-you|data-deletion|privacy|terms|refunds)(\/|$)/;

/** Whether a pop-up's page rule matches a storefront path. Both the path and productHrefs have the storefront base removed. */
export function pageMatches(rules: PopupRules, path: string, productHrefs: Record<string, string>) {
  const clean = path.replace(/\/+$/, "") || "/";
  if (QUIET.test(clean)) return false;
  if (rules.pages === "all") return true;
  if (rules.pages === "home") return clean === "/";
  const productPage = /^\/(p|s)\/[^/]+$/.test(clean);
  if (rules.pages === "products") return productPage;
  return productPage && rules.productIds.some((id) => productHrefs[id] === clean);
}

export function deviceMatches(rules: PopupRules, mobile: boolean) {
  return rules.devices === "all" || (rules.devices === "mobile") === mobile;
}

/** Frequency: when this visitor last saw it (ms) and whether it was this session. */
export function frequencyAllows(rules: PopupRules, lastSeen: number | null, seenThisSession: boolean, now = Date.now()) {
  if (lastSeen === null) return true;
  if (rules.frequency === "once") return false;
  if (rules.frequency === "day") return now - lastSeen >= 86_400_000;
  return !seenThisSession;
}

export function visitorMatches(rules: PopupRules, returning: boolean) {
  return rules.visitors === "all" || (rules.visitors === "returning") === returning;
}

/** The pop-up to show on this page: the highest priority that passes every rule, newest first on ties. */
export function choosePopup<T extends { id: string; priority: number; rules: PopupRules }>(
  popups: T[],
  ctx: { path: string; mobile: boolean; returning: boolean; productHrefs: Record<string, string>; seen: (id: string) => { last: number | null; session: boolean }; now?: number },
) {
  return [...popups]
    .sort((a, b) => b.priority - a.priority)
    .find((p) => {
      const seen = ctx.seen(p.id);
      return pageMatches(p.rules, ctx.path, ctx.productHrefs) && deviceMatches(p.rules, ctx.mobile) && visitorMatches(p.rules, ctx.returning) && frequencyAllows(p.rules, seen.last, seen.session, ctx.now);
    }) ?? null;
}
