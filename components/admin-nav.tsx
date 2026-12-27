"use client";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  FEATURE_NAV,
  type PlatformFeatureFlags,
} from "@/lib/platform-feature-definitions";
import { APP_NAV, type AppKey } from "@/lib/apps";
import {
  BarChart3,
  ClipboardCheck,
  Globe,
  LayoutDashboard,
  LayoutTemplate,
  Link2,
  Mail,
  MessageSquareQuote,
  Package,
  Percent,
  Plug,
  Radar,
  Receipt,
  Settings,
  Store,
  ShoppingBag,
  TicketPercent,
  Send,
  Gift,
  UsersRound,
  Truck,
  CreditCard,
  Blocks,
  AppWindow,
  AtSign,
  Workflow,
  Pin,
  Printer,
  Crosshair,
  Landmark,
  Users,
  ChevronDown,
} from "lucide-react";

// The sidebar, grouped in the order the work flows: find and build, sell and ship, grow, then setup.
export const ADMIN_GROUPS = [
  {
    label: null,
    links: [
      { href: "/admin", label: "Overview", Icon: LayoutDashboard },
      { href: "/admin/apps", label: "Apps", Icon: Blocks },
    ],
  },
  {
    label: "Build",
    links: [
      { href: "/admin/site", label: "Storefronts", Icon: LayoutDashboard },
      { href: "/admin/stores", label: "Single-product stores", Icon: Store },
      { href: "/admin/templates", label: "Templates", Icon: LayoutTemplate },
      { href: "/admin/research", label: "Research", Icon: Radar },
      { href: "/admin/products", label: "Products", Icon: Package },
    ],
  },
  {
    label: "Sell",
    links: [
      { href: "/admin/orders", label: "Orders", Icon: Receipt },
      { href: "/admin/fulfillment", label: "Fulfilment", Icon: Truck },
      { href: "/admin/printful", label: "Printful", Icon: Printer },
      { href: "/admin/pinterest", label: "Pinterest", Icon: Pin },
      { href: "/admin/google-merchant", label: "Google Merchant", Icon: ShoppingBag },
      { href: "/admin/margins", label: "Margins", Icon: Percent },
    ],
  },
  {
    label: "Grow",
    links: [
      { href: "/admin/analytics", label: "Analytics", Icon: BarChart3 },
      { href: "/admin/tracking", label: "Ads tracking", Icon: Crosshair },
      {
        href: "/admin/discounts",
        label: "Discount codes",
        Icon: TicketPercent,
      },
      { href: "/admin/campaigns", label: "Email campaigns", Icon: Send },
      { href: "/admin/subscribers", label: "Subscribers", Icon: Mail },
      { href: "/admin/automations", label: "Email automations", Icon: Workflow },
      { href: "/admin/email-sender", label: "Email senders", Icon: AtSign },
      { href: "/admin/popups", label: "Pop-ups", Icon: AppWindow },
      { href: "/admin/affiliates", label: "Affiliates", Icon: UsersRound },
      { href: "/admin/gift-cards", label: "Gift cards", Icon: Gift },
      { href: "/admin/reviews", label: "Reviews", Icon: MessageSquareQuote },
      { href: "/admin/links", label: "Short links", Icon: Link2 },
    ],
  },
  {
    label: "Setup",
    links: [
      { href: "/admin/setup", label: "Setup guide", Icon: ClipboardCheck },
      { href: "/admin/domains", label: "Domains", Icon: Globe },
      { href: "/admin/connections", label: "Connections", Icon: Plug },
      { href: "/admin/settings", label: "Store settings", Icon: Settings },
      { href: "/admin/tax", label: "Sales tax", Icon: Landmark },
      { href: "/admin/billing", label: "Plans & billing", Icon: CreditCard },
      {
        href: "/admin/go-live",
        label: "Go-live checklist",
        Icon: ClipboardCheck,
      },
    ],
  },
] as const;
export const ADMIN_LINKS: readonly (typeof ADMIN_GROUPS)[number]["links"][number][] =
  ADMIN_GROUPS.flatMap(
    (group): readonly (typeof ADMIN_GROUPS)[number]["links"][number][] =>
      group.links,
  );

/** Email pages sit together under one Marketing heading that folds, with shorter names. Keep them next to each other above. */
const MARKETING: Record<string, string> = {
  "/admin/campaigns": "Campaigns",
  "/admin/subscribers": "Subscribers",
  "/admin/automations": "Automations",
  "/admin/email-sender": "Email senders",
};

/** The platform owner's own pages. Kept out of ADMIN_LINKS so search never offers them to merchants. */
const OWNER_LINKS = [
  { href: "/admin/customers", label: "Customers", Icon: Users },
  { href: "/admin/platform", label: "Platform controls", Icon: Settings },
] as const;

/** The section a URL belongs to, by its longest matching link. New stores live under /admin/products. */
function sectionFor(pathname: string | null) {
  if (!pathname) return null;
  if (pathname.startsWith("/admin/products/new-store")) return "/admin/stores";
  return (
    [...ADMIN_LINKS, ...OWNER_LINKS]
      .map((link) => link.href)
      .filter(
        (href) =>
          pathname === href ||
          (href !== "/admin" && pathname.startsWith(`${href}/`)),
      )
      .sort((a, b) => b.length - a.length)[0] ?? null
  );
}

const SectionContext = createContext<{
  override: string | null;
  setOverride: (href: string | null) => void;
  /** The page being opened, from the click until it (or its loading state) is on screen. */
  opening: string | null;
  /** Opens a workspace page. The frame answers at once instead of waiting for the page's data. */
  open: (href: string) => void;
}>({ override: null, setOverride: () => {}, opening: null, open: () => {} });

export function useAdminNavigation() {
  const { opening, open } = useContext(SectionContext);
  return { opening, open };
}

const pathOf = (href: string) => href.split(/[?#]/)[0];

/** Holds a page's own section, for URLs that can't say it (a physical store's editor is under /admin/products). */
export function AdminNavProvider({ children }: { children: React.ReactNode }) {
  const [override, setOverride] = useState<string | null>(null);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [target, setTarget] = useState<string | null>(null);
  const open = useCallback((href: string) => {
    // A new query on the page already showing (a tab, one order) keeps that page on screen.
    const leaving = pathOf(href) !== window.location.pathname;
    setTarget(leaving ? pathOf(href) : null);
    if (leaving) window.scrollTo({ top: 0, behavior: "instant" });
    startTransition(() => router.push(href));
  }, [router]);
  return (
    <SectionContext.Provider value={{ override, setOverride, opening: pending ? target : null, open }}>
      {children}
    </SectionContext.Provider>
  );
}

/** Rendered by a page to name its section; cleared when the page goes away. */
export function NavSection({ href }: { href: string }) {
  const { setOverride } = useContext(SectionContext);
  useEffect(() => {
    setOverride(href);
    return () => setOverride(null);
  }, [href, setOverride]);
  return null;
}

/** Pages only PodStore's own workspace has: its checklist covers CJ and the platform's hosting. */
const PLATFORM_WORKSPACE_ONLY = new Set(["/admin/go-live"]);

/** Open while one of its pages is showing, unless folded by hand; the icon-only and phone menus always list everything. */
function MarketingLinks({ current, children }: { current: boolean; children: React.ReactNode }) {
  const id = useId();
  // A choice lasts until the owner enters or leaves these pages.
  const [state, setState] = useState({ open: current, current });
  if (state.current !== current) setState({ open: current, current });
  const { open } = state;
  return (
    <>
      <button
        type="button"
        className={`nav-sub-toggle${current ? " is-current" : ""}`}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setState({ open: !open, current })}
      >
        <Send size={18} aria-hidden="true" />
        <span>Marketing</span>
        <ChevronDown size={16} aria-hidden="true" className="nav-sub-chevron" />
      </button>
      <div id={id} className="nav-sub" data-open={open}>{children}</div>
    </>
  );
}

export function AdminNav({
  featureFlags,
  apps,
  platformWorkspace = false,
  platformAdmin = false,
}: { featureFlags?: PlatformFeatureFlags; apps?: readonly AppKey[]; platformWorkspace?: boolean; platformAdmin?: boolean } = {}) {
  const pathname = usePathname();
  const { override, opening, open } = useContext(SectionContext);
  const fromUrl = sectionFor(opening ?? pathname);
  // The override belongs to the page that set it; while another page loads, the URL decides.
  const active =
    !opening && override && (fromUrl === "/admin/products" || fromUrl === "/admin/stores" || fromUrl === override)
      ? override
      : fromUrl;
  const navRef = useRef<HTMLElement>(null);
  // The links scroll between the pinned brand and account links; keep the current one in view.
  useEffect(() => {
    const nav = navRef.current;
    const link = nav?.querySelector<HTMLElement>('a[aria-current="page"]');
    if (!nav || !link || nav.scrollHeight <= nav.clientHeight) return;
    const box = nav.getBoundingClientRect();
    const item = link.getBoundingClientRect();
    if (item.top < box.top || item.bottom > box.bottom)
      nav.scrollTop += item.top - box.top - (box.height - item.height) / 2;
  }, [active]);
  return (
    <nav ref={navRef} aria-label="Studio navigation">
      {ADMIN_GROUPS.map((group) => {
        const links = (group.label === "Sell" && platformAdmin ? [group.links[0], ...OWNER_LINKS, ...group.links.slice(1)] : [...group.links])
          .filter(
            ({ href }) =>
              (platformWorkspace || !PLATFORM_WORKSPACE_ONLY.has(href)) &&
              (!FEATURE_NAV[href] ||
                featureFlags?.[FEATURE_NAV[href]!] !== false) &&
              // An app's page is listed once it's installed; until apps load, keep the link.
              (!APP_NAV[href] || !apps || apps.includes(APP_NAV[href]!)),
          );
        const marketing = links.filter(({ href }) => MARKETING[href]);
        const item = ({ href, label, Icon }: (typeof links)[number]) => (
          <Link
            key={href}
            href={href}
            className={active === href ? "active" : ""}
            aria-current={active === href ? "page" : undefined}
            title={label}
            onNavigate={(event) => { event.preventDefault(); open(href); }}
          >
            <Icon size={18} />
            {MARKETING[href] ?? label}
          </Link>
        );
        return <div
          key={group.label ?? "home"}
          className="nav-group"
          role="group"
          aria-label={group.label ?? "Home"}
        >
          {group.label && (
            <span className="nav-group-label" aria-hidden="true">
              {group.label}
            </span>
          )}
          {links.map((link) =>
            !MARKETING[link.href] ? item(link)
              : link === marketing[0] ? (
                <MarketingLinks key="marketing" current={marketing.some(({ href }) => href === active)}>
                  {marketing.map(item)}
                </MarketingLinks>
              ) : null)}
        </div>;
      })}
    </nav>
  );
}
