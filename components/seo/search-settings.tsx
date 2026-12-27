"use client";
import { useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowUpRight, Check, CircleAlert, Copy, Lightbulb, Search } from "lucide-react";
import { GOOGLE_FILE, parseGoogleVerification, SEO_LENGTH, SeoSettingsError, type SeoIssue, type SeoSettings } from "@/lib/seo-settings";
import "./search-settings.css";

// How one page appears on Google and when its link is shared, and the owner's own words for it.
// Both editors (the storefront studio and the product store editor) use this panel; each passes its
// own photo picker, since the storefront and a product keep their photos in different places.

/** Only the fields that are set, or undefined when none are, so saved documents stay small. */
function tidy(seo: SeoSettings): SeoSettings | undefined {
  const next: SeoSettings = {
    ...(seo.title ? { title: seo.title } : {}),
    ...(seo.description ? { description: seo.description } : {}),
    ...(seo.image ? { image: seo.image } : {}),
    ...(seo.hidden ? { hidden: true } : {}),
  };
  return Object.keys(next).length ? next : undefined;
}

/** "example.com › collections › linen", the way Google prints an address above a result. */
function crumbs(url: string, host: string) {
  try {
    const parsed = new URL(url, host ? `https://${host}` : "https://your-store.example");
    return [parsed.host, ...parsed.pathname.split("/").filter(Boolean).map(decodeURIComponent)].join(" › ");
  } catch {
    return url;
  }
}

const noChange = () => () => {};
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

export function SearchPreview({ siteName, url, title, description, hidden }: {
  siteName: string; url: string; title: string; description: string; hidden?: boolean;
}) {
  // Relative addresses get this browser's host, which is where the page lives until a domain is added.
  const host = useSyncExternalStore(noChange, () => window.location.host, () => "");
  return (
    <div className={`seo-preview${hidden ? " is-hidden" : ""}`} aria-label="How this page could look on Google">
      <div className="seo-preview-site">
        <span className="seo-preview-icon" aria-hidden>{siteName.trim().charAt(0).toUpperCase() || "•"}</span>
        <span>
          <strong>{siteName || "Your store"}</strong>
          <small>{crumbs(url, host)}</small>
        </span>
      </div>
      <p className="seo-preview-title">{cut(title || "Untitled page", SEO_LENGTH.title)}</p>
      <p className="seo-preview-text">{description ? cut(description, SEO_LENGTH.description + 5) : "Google will pick some words from the page."}</p>
      {hidden && <p className="seo-preview-note">Hidden from search results</p>}
    </div>
  );
}

function Counter({ length, limit }: { length: number; limit: number }) {
  return <span className={`seo-count${length > limit ? " is-over" : ""}`}>{length} / {limit}</span>;
}

export function SearchSettings({ label, siteName, url, auto, value, onChange, image, imageHelp }: {
  /** The page's name, e.g. "Home page" or "Collection: Linen". */
  label: string;
  siteName: string;
  /** Its public address, absolute or relative to this site. */
  url: string;
  /** What the page uses when the owner leaves a field empty. */
  auto: { title: string; description: string };
  value: SeoSettings | undefined;
  onChange: (next: SeoSettings | undefined) => void;
  /** The editor's own photo picker, bound to value.image. */
  image?: ReactNode;
  imageHelp?: string;
}) {
  const id = useId();
  const seo = value ?? {};
  const set = (update: Partial<SeoSettings>) => onChange(tidy({ ...seo, ...update }));
  const title = seo.title ?? "";
  const description = seo.description ?? "";
  return (
    <div className="seo-settings">
      <SearchPreview siteName={siteName} url={url} title={title || auto.title} description={description || auto.description} hidden={seo.hidden} />
      <div className="seo-switch-row">
        <span>
          <strong id={`${id}-shown`}>Show in search results</strong>
          <small>{seo.hidden ? `Google will leave ${label.toLowerCase()} out. Visitors can still open it from your links.` : "Google can list this page. Turn off for pages only meant for people you send there."}</small>
        </span>
        <button type="button" role="switch" className="seo-switch" aria-checked={!seo.hidden} aria-labelledby={`${id}-shown`} onClick={() => set({ hidden: !seo.hidden })}>
          <span aria-hidden />
        </button>
      </div>
      <div className="seo-field">
        <span className="seo-label">
          <label htmlFor={`${id}-title`}>Search title</label>
          <Counter length={(title || auto.title).length} limit={SEO_LENGTH.title} />
        </span>
        <input id={`${id}-title`} value={title} maxLength={90} placeholder={auto.title} onChange={(event) => set({ title: event.target.value })} />
        <small>{title ? "Shown exactly as written; your store name isn't added." : "Leave empty to use the one shown, made from the page's name."}</small>
      </div>
      <div className="seo-field">
        <span className="seo-label">
          <label htmlFor={`${id}-description`}>Search description</label>
          <Counter length={(description || auto.description).length} limit={SEO_LENGTH.description} />
        </span>
        <textarea id={`${id}-description`} rows={3} value={description} maxLength={320} placeholder={auto.description || "One or two sentences about what shoppers find here."} onChange={(event) => set({ description: event.target.value })} />
        <small>{description ? "Put the words people search for first." : auto.description ? "Leave empty to use the text shown, taken from the page." : "Write one or two sentences, or Google picks some text from the page."}</small>
      </div>
      {image && (
        <div className="seo-field">
          {image}
          <small>{imageHelp ?? "Shown when the link is shared in messages and on social media. Leave empty to use the page's main photo. Wide photos work best (1200 × 630)."}</small>
        </div>
      )}
    </div>
  );
}

/** The checks for the whole store, each with a button that opens the page's settings. */
export function SearchChecklist({ issues, onOpen }: { issues: SeoIssue[]; onOpen?: (where: string) => void }) {
  if (!issues.length)
    return (
      <p className="seo-all-good">
        <Search size={16} aria-hidden /> Every page has its own title and description. Nice work.
      </p>
    );
  return (
    <ul className="seo-checklist">
      {issues.map((issue, index) => (
        <li key={index} className={`is-${issue.level}`}>
          {issue.level === "fix" ? <CircleAlert size={16} aria-hidden /> : <Lightbulb size={16} aria-hidden />}
          <span>{issue.message}</span>
          {onOpen && <button type="button" onClick={() => onOpen(issue.where)}>Open</button>}
        </li>
      ))}
    </ul>
  );
}

function CopyText({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="seo-copy">
      <code>{text}</code>
      <button
        type="button"
        aria-label={`Copy ${text}`}
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          });
        }}
      >
        {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
        {copied ? "Copied" : "Copy"}
      </button>
    </span>
  );
}

/**
 * Connecting a store's address to Google Search Console: which address to add, where to paste
 * Google's verification code, and the sitemap to submit afterwards.
 */
export function SearchConsoleSetup({ address, value, onChange, published, what = "storefront" }: {
  /** The public address: a custom domain, or the /sites/<id> or /s/<slug> address. */
  address: string;
  value: string | undefined;
  onChange: (next: string | undefined) => void;
  published: boolean;
  /** What is being connected, in the steps' wording. */
  what?: "storefront" | "store";
}) {
  const id = useId();
  const [text, setText] = useState(value ?? "");
  const [problem, setProblem] = useState("");
  const base = address.replace(/\/$/, "");
  // A whole domain can use Google's HTML tag; an address with a path redirects, so it uses the HTML file.
  const ownDomain = /^https?:\/\/[^/]+$/.test(base);
  const property = `${base}/`;
  const saved = value ? (GOOGLE_FILE.test(value) ? `HTML file ${value}` : "HTML tag") : "";
  return (
    <div className="seo-console">
      <ol>
        <li>
          <span>
            Open{" "}
            <a href="https://search.google.com/search-console/welcome" target="_blank" rel="noreferrer">
              Google Search Console <ArrowUpRight size={13} aria-hidden />
            </a>{" "}
            and add a <strong>URL prefix</strong> property for your store&apos;s address:
          </span>
          <CopyText text={property} />
          {ownDomain && <small>Prefer a Domain property? Add the TXT record Google gives you at your domain provider instead; nothing is needed here.</small>}
        </li>
        <li>
          <span>
            Under <strong>Other verification methods</strong>, choose{" "}
            {ownDomain ? <><strong>HTML tag</strong> or <strong>HTML file</strong></> : <strong>HTML file</strong>}
            {ownDomain ? ", copy the tag or the file's name" : " and copy the file's name (no need to download it)"}, and paste it here:
          </span>
          <input
            id={`${id}-code`}
            aria-label="Google verification code"
            value={text}
            placeholder={ownDomain ? '<meta name="google-site-verification" content="…" />' : "google1a2b3c4d5e6f7a8b.html"}
            onChange={(event) => {
              setText(event.target.value);
              try {
                const parsed = parseGoogleVerification(event.target.value);
                setProblem("");
                onChange(parsed || undefined);
              } catch (error) {
                setProblem(error instanceof SeoSettingsError ? error.message : "Check the code and try again.");
              }
            }}
          />
          {problem ? <small className="seo-error" role="alert">{problem}</small> : saved && <small className="seo-ok"><Check size={13} aria-hidden /> {saved} added.</small>}
        </li>
        <li>
          <span>
            {published ? "Publish" : `Publish your ${what}`} so the change goes live, then press <strong>Verify</strong> in Search Console.
          </span>
        </li>
        <li>
          <span>Once verified, open <strong>Sitemaps</strong> in Search Console and submit:</span>
          <CopyText text={`${base}/sitemap.xml`} />
          <small>{what === "storefront" ? "It lists every page and product of this storefront, and updates itself as you add more." : "It lists your store's page and keeps itself up to date."}</small>
        </li>
      </ol>
    </div>
  );
}

/**
 * Listing the products on Google Shopping: the store's product feed (lib/google-feed.ts) for Google
 * Merchant Center, which fetches it daily. Free listings need no ads account.
 */
export function ShoppingFeedSetup({ address, feedUrl, published, what = "storefront" }: {
  /** The public address the owner claims in Merchant Center: a custom domain, or the /sites/<id> or /s/<slug> address. */
  address: string;
  feedUrl: string;
  published: boolean;
  what?: "storefront" | "store";
}) {
  const base = address.replace(/\/$/, "");
  return (
    <div className="seo-console">
      <ol>
        <li>
          <span>
            Open{" "}
            <a href="https://merchants.google.com/" target="_blank" rel="noreferrer">
              Google Merchant Center <ArrowUpRight size={13} aria-hidden />
            </a>{" "}
            and add your {what}&apos;s address as your website:
          </span>
          <CopyText text={`${base}/`} />
          <small>If Search Console already verified this address with the same Google account, Merchant Center accepts it straight away.</small>
        </li>
        <li>
          <span>
            Under <strong>Products</strong>, choose <strong>Add products from a file</strong>, then{" "}
            <strong>Add a link to your file</strong>, and paste:
          </span>
          <CopyText text={feedUrl} />
          <small>
            {published ? "It" : `Once your ${what} is published, it`} lists every product option with its price, sale price,
            photos and US shipping, and keeps itself up to date. Ask Google to fetch it daily. If your supplier prices US
            delivery live, it sends the shipping cost saved for each option in Margins, which CJ and Printful products
            refresh every day. Options without one need US shipping set in Merchant Center.
          </small>
        </li>
        <li>
          <span>
            Turn on <strong>free listings</strong> when Merchant Center offers them. Google reviews new products
            before they show, which usually takes a few days.
          </span>
        </li>
      </ol>
    </div>
  );
}
