import type { StoreSite } from "./store-site";

// PodStore Apps: optional features a workspace installs from /admin/apps. Core selling (products,
// orders, checkout, discounts, reviews, the email list) is always on; anything here is off until the
// owner installs it. Installs live in workspace_apps (lib/workspace-apps.ts).
//
// Removing an app hides its pages and storefront pieces and stops new activity, but keeps its data and
// settings, so installing it again picks up where it left off. Anything a customer already paid for keeps
// working: gift cards that were sold can still be spent at checkout.

export type AppCategory = "Sell more" | "Marketing" | "Fulfilment";

export type AppDefinition = {
  name: string;
  category: AppCategory;
  /** One line for the app card. */
  tagline: string;
  /** What installing it adds, one short item each. */
  adds: string[];
  /** Where to set it up once installed. */
  setup: { label: string; href: string };
  /** What removing it stops, and what it keeps. */
  stops: string;
  keeps: string;
  /** A plan note, when part of the app needs one. */
  planNote?: string;
  icon: "gift" | "users" | "timer" | "shopping-bag" | "search" | "truck" | "bell" | "popup" | "printer" | "pin" | "workflow" | "google";
  /** The date it became an app, YYYY-MM-DD. */
  added: string;
};

export const APPS = {
  gift_cards: {
    name: "Gift cards",
    category: "Sell more",
    tagline: "Sell gift cards on your storefront, and issue cards yourself for giveaways or apologies.",
    adds: [
      "A Gift cards page on your storefront, with a footer link",
      "Codes emailed to the recipient with the buyer's message",
      "A Gift cards page in your dashboard to issue cards and see balances",
    ],
    setup: { label: "Turn on sales in the storefront studio, Products step", href: "/admin/gift-cards" },
    stops: "Hides the storefront Gift cards page and stops new cards being sold or issued.",
    keeps: "Every card already sold or issued still works at checkout until its balance is spent, and your card list is kept.",
    planNote: "Selling cards on a storefront needs the Grow plan.",
    icon: "gift",
    added: "2026-12-02",
  },
  affiliates: {
    name: "Affiliates",
    category: "Marketing",
    tagline: "Give creators their own link and a commission, and see the sales they bring.",
    adds: [
      "A link for each creator, like /via/sam",
      "Visits, paid orders and commission per creator",
      "A record of what you've paid out and what you still owe",
    ],
    setup: { label: "Add your first creator", href: "/admin/affiliates" },
    stops: "Creator links still take visitors to your store, but new visits and sales aren't credited.",
    keeps: "Creators, their codes, past sales and payouts are kept.",
    icon: "users",
    added: "2026-12-02",
  },
  countdown: {
    name: "Countdown timers",
    category: "Sell more",
    tagline: "A live sale countdown that disappears by itself when the time is up.",
    adds: [
      "A countdown bar above your storefront header",
      "A countdown in a product page's announcement bar",
    ],
    setup: { label: "Set one in the storefront studio, Homepage step", href: "/admin/site" },
    stops: "Hides every countdown on your storefronts and product pages.",
    keeps: "Your countdown settings are kept for next time.",
    icon: "timer",
    added: "2026-12-02",
  },
  order_bump: {
    name: "Order bump",
    category: "Sell more",
    tagline: "Offer one more product in the bag, added without leaving it.",
    adds: ["A product suggestion in the storefront bag with an Add button", "Colours and sizes picked right inside the offer"],
    setup: { label: "Choose the product in the storefront studio, Products step", href: "/admin/site" },
    stops: "Takes the offer out of the bag.",
    keeps: "The product and line you chose are kept.",
    icon: "shopping-bag",
    added: "2026-12-02",
  },
  seo: {
    name: "Search & SEO",
    category: "Marketing",
    tagline: "Your own Google titles and descriptions for every page, and a checklist of what to fix.",
    adds: [
      "A Search & sharing step in the storefront studio and a Search tab for each product",
      "Your own search title, description and shared-link photo for every page, with a Google preview",
      "A switch to keep a page out of Google, and a checklist of what to fix",
    ],
    setup: { label: "Open Search & sharing in the storefront studio", href: "/admin/site" },
    stops: "Pages go back to their automatic titles and descriptions, hidden pages can be listed in search again, a Search Console code pasted in the studio is no longer shown (one added in Channels stays), and Google Shopping feed addresses copied from the studio stop answering unless Google Merchant Center is installed.",
    keeps: "Every title, description, photo and verification code you wrote is kept for when you install it again. Automatic search data stays on for every store.",
    icon: "search",
    added: "2026-12-05",
  },
  free_shipping: {
    name: "Free-shipping goal",
    category: "Sell more",
    tagline: "Free shipping over an amount you choose, with a bar that shows shoppers how close they are.",
    adds: [
      "A progress bar in the storefront bag: “You're $12 away from free shipping”",
      "“Free US shipping over $50” in the buy box of every product page",
      "Free delivery at checkout once the order reaches your amount",
    ],
    setup: { label: "Set your amount in the storefront studio, Products step", href: "/admin/site" },
    stops: "Takes the bar and the buy-box line away, and checkout charges your usual shipping again.",
    keeps: "Your amounts are kept for next time.",
    icon: "truck",
    added: "2026-12-06",
  },
  stock_alerts: {
    name: "Back-in-stock alerts",
    category: "Sell more",
    tagline: "Shoppers leave their email on a sold-out option and hear the moment it's back.",
    adds: [
      "“Email me when it's back” on sold-out options, on every product page",
      "One email to each shopper as soon as you add stock, with a link straight to that option",
      "How many shoppers are waiting, next to each option's stock in the store editor",
    ],
    setup: { label: "Set stock counts in the store editor, Product tab", href: "/admin/stores" },
    stops: "Sold-out options no longer ask for an email, and no back-in-stock emails are sent.",
    keeps: "Shoppers already waiting stay on the list, and hear when stock returns if you install it again.",
    icon: "bell",
    added: "2026-12-06",
  },
  popups: {
    name: "Pop-up campaigns",
    category: "Marketing",
    tagline: "Black Friday, Christmas or a sign-up offer: designed pop-ups that switch themselves on and off.",
    adds: [
      "Ready-made templates (Black Friday, Christmas, sign-up offer, exit offer, flash sale and more) in your brand's colours",
      "Centred pop-ups, corner slide-ins, full-screen takeovers and top or bottom bars, with images, codes and countdowns",
      "Start and end dates, and rules for which pages, visitors and devices see it, and how often",
      "Views, clicks, sign-ups and the orders each campaign's code brought in",
    ],
    setup: { label: "Create your first pop-up", href: "/admin/popups" },
    stops: "No pop-ups show on your storefronts.",
    keeps: "Every campaign, with its design, dates and results, is kept for when you install it again.",
    icon: "popup",
    added: "2026-12-19",
  },
  printful: {
    name: "Printful print-on-demand",
    category: "Fulfilment",
    tagline: "Put your designs on tees, hoodies, mugs and posters. Printful prints and ships each order for you.",
    adds: [
      "Connect your own Printful account in one click",
      "Pick a product from Printful’s catalogue, upload your artwork and get mockup photos made for you",
      "Printful’s cost and your margin beside every price, before you publish",
      "Paid orders go to Printful automatically (or wait for your approval), and tracking comes back to your customer by email",
    ],
    setup: { label: "Connect Printful", href: "/admin/printful" },
    stops: "New orders are no longer sent to Printful; you’d order them yourself.",
    keeps: "Your Printful products, their designs and your connection stay, ready for when you install it again.",
    icon: "printer",
    added: "2026-12-19",
  },
  pinterest: {
    name: "Pinterest",
    category: "Marketing",
    tagline: "Find what people are searching for on Pinterest, list your products there and publish Pins you approve.",
    adds: [
      "Pinterest Trends inside PodStore: growing searches, seasonal interest and trending product categories, matched to products you can make",
      "A Pinterest catalogue feed per storefront, so your products become shoppable Product Pins",
      "Website claiming, an optional Save button, the Pinterest tag and server-side purchase tracking",
      "Pin drafts from your products, published only when you approve each one and its time",
    ],
    setup: { label: "Set up Pinterest", href: "/admin/pinterest" },
    stops: "The feed, tag, Save button and scheduled Pins stop; nothing new is sent to Pinterest.",
    keeps: "Your connection, settings and Pin drafts stay, ready for when you install it again.",
    icon: "pin",
    added: "2026-12-19",
  },
  email_automations: {
    name: "Email automations",
    category: "Marketing",
    tagline: "Emails that send themselves from your shop's own domain: welcome, unfinished checkout, after purchase and win back.",
    adds: [
      "Four series for each shop, with drafts ready to edit: add, remove, reorder and time up to 10 emails in each",
      "An unticked box in the bag, so shoppers can agree to emails about the bag they leave",
      "Results for every series: sent, clicked, orders, revenue and unsubscribes",
      "Emails in the shop's own look, with a product, a discount code or a private file link",
      "Live preview, test emails to yourself, and an on/off switch",
      "Unsubscribe links, bounce and spam handling, and sending limits that protect your domain",
    ],
    setup: { label: "Open your email series", href: "/admin/automations" },
    stops: "Automation emails stop straight away, including for people partway through a series.",
    keeps: "Your emails, who has had what and your sending address stay, ready for when you install it again.",
    icon: "workflow",
    added: "2026-12-25",
  },
  google_merchant: {
    name: "Google Merchant Center",
    category: "Marketing",
    tagline: "List your products on Google: connect your Merchant Center account, send your products every day and see what Google approves.",
    adds: [
      "Connect your own Merchant Center account with Google's sign-in",
      "Your storefront's website claimed in Merchant Center, with Google's check added for you",
      "A product feed Google fetches every day, and again whenever you ask",
      "Approved, pending and disapproved products, with what to fix and a link to fix it",
      "Google categories, gender and age group on many products at once",
    ],
    setup: { label: "Connect Google", href: "/admin/google-merchant" },
    stops: "Google can no longer fetch the product feed, and your storefronts stop showing Google's website check. Listings already in Merchant Center fade out within about 30 days.",
    keeps: "Your connection, linked accounts and product details stay, ready for when you install it again.",
    icon: "google",
    added: "2026-12-28",
  },
} as const satisfies Record<string, AppDefinition>;

export type AppKey = keyof typeof APPS;
export const APP_KEYS = Object.keys(APPS) as AppKey[];
export const isAppKey = (value: unknown): value is AppKey =>
  typeof value === "string" && Object.hasOwn(APPS, value);

/** Dashboard pages that belong to an app; their sidebar links show only once it's installed. */
export const APP_NAV: Partial<Record<string, AppKey>> = {
  "/admin/gift-cards": "gift_cards",
  "/admin/affiliates": "affiliates",
  "/admin/popups": "popups",
  "/admin/printful": "printful",
  "/admin/pinterest": "pinterest",
  "/admin/automations": "email_automations",
  "/admin/google-merchant": "google_merchant",
};

/**
 * The storefront as shoppers see it: settings of apps that aren't installed are left out. The saved
 * draft keeps them, so reinstalling an app brings its settings back.
 */
export function withApps(site: StoreSite, installed: readonly AppKey[]): StoreSite {
  const has = (key: AppKey) => installed.includes(key);
  const shown: StoreSite = { ...site };
  if (!has("countdown")) delete shown.countdown;
  if (!has("order_bump")) delete shown.bagOffer;
  if (!has("gift_cards")) delete shown.giftCards;
  if (!has("free_shipping")) delete shown.freeShipping;
  if (!has("seo")) {
    delete shown.seo;
    delete shown.googleVerification;
    if (shown.collections.some((c) => c.seo)) shown.collections = shown.collections.map((c) => ({ ...c, seo: undefined }));
    if (shown.pages.some((p) => p.seo)) shown.pages = shown.pages.map((p) => ({ ...p, seo: undefined }));
  }
  if (!shown.giftCards?.enabled && shown.navigation.some((n) => n.target === "gift-card"))
    shown.navigation = shown.navigation.filter((n) => n.target !== "gift-card");
  return shown;
}
