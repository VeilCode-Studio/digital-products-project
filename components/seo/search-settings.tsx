"use client";
import Link from "next/link";
import { useId, useSyncExternalStore, type ReactNode } from "react";
import { ArrowRight, CircleAlert, Lightbulb, Search } from "lucide-react";
import { SEO_LENGTH, type SeoIssue, type SeoSettings } from "@/lib/seo-settings";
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

/**
 * Where a store is connected to Google. Search Console and the Google Shopping feed each have one home, in Channels
 * and Google Merchant; the editors point there. A code pasted in an editor earlier stays saved and keeps working.
 */
export function GoogleConnections({ place }: { place: string }) {
  const id = encodeURIComponent(place);
  return (
    <div className="seo-google">
      <Link href={`/admin/channels?store=${id}`}>
        <strong>Google Search Console</strong>
        <span>See which searches bring shoppers to your store. PodStore adds Google&apos;s tag for you.</span>
        <em>Open Channels <ArrowRight size={14} aria-hidden /></em>
      </Link>
      <Link href={`/admin/google-merchant?shop=${id}`}>
        <strong>Google Shopping</strong>
        <span>List your products on Google for free, with their photo and price. Downloads aren&apos;t listed there.</span>
        <em>Open Google Merchant <ArrowRight size={14} aria-hidden /></em>
      </Link>
    </div>
  );
}
