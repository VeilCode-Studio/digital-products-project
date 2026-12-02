// What's new on the platform, newest first, shown under Platform controls (components/feature-log.tsx).
// Add an entry here whenever a feature ships, with the date it was added (YYYY-MM-DD, UTC) and where
// merchants find it. Entries before 2026-12-02 were reconstructed from the git history.

export type FeatureLogEntry = {
  name: string;
  /** One plain sentence on what it does for a merchant. */
  summary: string;
  /** The date it was added, YYYY-MM-DD. */
  added: string;
  /** Where to find it in the dashboard, if it has a page. */
  href?: string;
  area: "Build" | "Sell" | "Grow" | "Setup" | "Platform";
};

export const FEATURE_LOG: FeatureLogEntry[] = [
  { name: "Video on homepage blocks", area: "Build", added: "2026-12-03", href: "/admin/site",
    summary: "Play a short silent looping video in your welcome banner, colour banner or photo-with-text block, with your photo shown while it loads." },
  { name: "Header and footer layouts", area: "Build", added: "2026-12-03", href: "/admin/site",
    summary: "Four header and four footer arrangements, including your name set huge across the footer, plus a header that stays put or scrolls away." },
  { name: "Social links and footer message", area: "Build", added: "2026-12-03", href: "/admin/site",
    summary: "Link your Instagram, TikTok and other profiles from your footer and menu, and add a short line of your own to the footer." },
  { name: "Saved blocks", area: "Build", added: "2026-12-03", href: "/admin/site",
    summary: "Save any homepage block with its words, photos and style, then add it to this or any of your other storefronts." },
  { name: "Show blocks on phones or computers only", area: "Build", added: "2026-12-03", href: "/admin/site",
    summary: "Choose which screens each homepage block appears on, so phone shoppers can get a different block from desktop shoppers." },
  { name: "Six new homepage blocks", area: "Build", added: "2026-12-02", href: "/admin/site",
    summary: "Photo with text, photo gallery or lookbook, product spotlight with Add to bag, customer quotes, questions and answers, and numbers." },
  { name: "Style any homepage block", area: "Build", added: "2026-12-02", href: "/admin/site",
    summary: "Give each block its own background (page, soft, accent or dark), spacing and alignment, and a button that opens the shop, a collection, a page or a product." },
  { name: "Seven more fonts", area: "Build", added: "2026-12-02", href: "/admin/site",
    summary: "Playfair, Cormorant, DM Serif, Syne and Outfit for headings, plus DM Sans, Outfit and Lora for body text." },
  { name: "Complete themes", area: "Build", added: "2026-12-02", href: "/admin/templates",
    summary: "Finished furniture, skincare and fashion shops with photos, collections, pages and sample products with several photos each. Install one, swap in your photos and go." },
  { name: "Photos on homepage blocks and collections", area: "Build", added: "2026-12-02", href: "/admin/site",
    summary: "Give your story and banner blocks a photo, and each collection its own tile photo. Product cards show a second photo on hover." },
  { name: "Apps", area: "Platform", added: "2026-12-02", href: "/admin/apps",
    summary: "Install the extras your store needs, like gift cards, affiliates, countdowns and the order bump, and remove them any time without losing their data." },
  { name: "Gift cards", area: "Sell", added: "2026-12-02", href: "/admin/gift-cards",
    summary: "Shoppers buy gift cards on your storefront and the recipient gets the code by email. Issue cards yourself, and the balance carries over until it's spent." },
  { name: "Countdown timers", area: "Sell", added: "2026-12-02", href: "/admin/site",
    summary: "A live sale countdown above your storefront header, or in a product page's announcement bar, that disappears by itself when the time is up." },
  { name: "Products in campaign emails", area: "Grow", added: "2026-12-02", href: "/admin/campaigns",
    summary: "Showcase up to three products in a campaign email, each with its photo, price and a Shop now button." },
  { name: "Email campaigns", area: "Grow", added: "2026-12-02", href: "/admin/campaigns",
    summary: "Write one email and send it to every subscriber who agreed to hear from you, with a test send first and unsubscribe links built in." },
  { name: "Order bump in the bag", area: "Sell", added: "2026-12-02", href: "/admin/site",
    summary: "Offer one extra product at the bottom of the storefront bag with a one-tap Add button. Set it in the studio's Products step." },
  { name: "Bag reminders", area: "Sell", added: "2026-12-02", href: "/admin/orders",
    summary: "Shoppers can leave their email in the bag; if they don't finish, they get one reminder with a link that refills their bag." },
  { name: "Affiliates", area: "Grow", added: "2026-12-02", href: "/admin/affiliates",
    summary: "Give creators their own link and commission, then see their visits, sales and what you owe them." },
  { name: "Template library", area: "Build", added: "2026-12-01", href: "/admin/templates",
    summary: "Browse storefront designs and single-product themes in one place and start a store from any of them." },
  { name: "Working bag in draft previews", area: "Build", added: "2026-12-01", href: "/admin/site",
    summary: "The studio and private preview links have a working bag and Add to bag buttons. Checkout stays off until you publish." },
  { name: "Newsletter sign-up block", area: "Grow", added: "2026-12-01", href: "/admin/site",
    summary: "A homepage block where visitors subscribe, with a confirmation email before they're added to your list." },
  { name: "Storefront templates and guided builder", area: "Build", added: "2026-12-01", href: "/admin/site",
    summary: "Ready-made designs for many kinds of shop and a step-by-step studio with a store checklist." },
  { name: "Workspace plans and billing", area: "Setup", added: "2026-12-01", href: "/admin/billing",
    summary: "Subscription plans with a free trial, and selling access that follows the plan." },
  { name: "Platform controls", area: "Platform", added: "2026-11-30", href: "/admin/platform",
    summary: "Switch platform features on or off for every workspace, with a recorded reason for each change." },
  { name: "Multiple storefronts", area: "Build", added: "2026-11-30", href: "/admin/site",
    summary: "Run several branded storefronts, each with its own catalog, design and private preview link." },
  { name: "Visual storefront builder", area: "Build", added: "2026-11-30", href: "/admin/site",
    summary: "Build a multi-product store visually and sell many products in one bag." },
  { name: "Setup guide", area: "Setup", added: "2026-11-29", href: "/admin/setup",
    summary: "A visual checklist that verifies each launch step, including Stripe, before you go live." },
  { name: "Workspaces for every merchant", area: "Platform", added: "2026-11-28",
    summary: "Sign up, get your own workspace, and keep products, orders and media private to it." },
  { name: "Domains", area: "Setup", added: "2026-11-26", href: "/admin/domains",
    summary: "Connect your own web address or buy one, with checked DNS and a reviewed purchase." },
  { name: "CJ fulfilment", area: "Sell", added: "2026-11-25", href: "/admin/fulfillment",
    summary: "Order from CJ in one click, follow orders to delivery, and get stock alerts." },
  { name: "Margins", area: "Sell", added: "2026-11-19", href: "/admin/margins",
    summary: "Supplier costs per variant, real costs from orders, and daily re-pricing checks." },
  { name: "Thank-you add-ons", area: "Sell", added: "2026-11-19", href: "/admin/discounts",
    summary: "A code for next time and products that pair with the order, right after payment." },
  { name: "Reviews", area: "Grow", added: "2026-11-19", href: "/admin/reviews",
    summary: "One review request per order, verified reviews you approve, and stars on Google." },
  { name: "Email list", area: "Grow", added: "2026-11-19", href: "/admin/subscribers",
    summary: "A free download in exchange for an email, opt-in marketing consent and one-click unsubscribe." },
  { name: "Discount codes", area: "Grow", added: "2026-11-19", href: "/admin/discounts",
    summary: "Codes like TIKTOK10 and the sales each one brings in." },
  { name: "Google visibility", area: "Grow", added: "2026-11-19",
    summary: "Sitemap, robots rules, product data and link previews so products show up well in search." },
];
