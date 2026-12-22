import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Mail, ShieldCheck } from "lucide-react";
import {
  productsForSite,
  siteMediaSrc,
  type SitePage,
  type SiteProduct,
  type StoreSite,
} from "@/lib/store-site";
import { LEGAL_KINDS, LEGAL_TITLES, type LegalDocument, type LegalKind } from "@/lib/site-legal";
import { ProductCard } from "./site-view";

// Storefront content pages (About and friends) and policy pages, in the store's own look.

type Block = { type: "h" | "p" | "list"; text: string[] };
/**
 * Page text is plain text. A blank line starts a new paragraph, a line starting with "## " is a
 * heading and lines starting with "- " form a list. Nothing is interpreted as HTML.
 */
export function pageBlocks(body: string): Block[] {
  return body
    .split(/\n\s*\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .flatMap((chunk): Block[] => {
      const lines = chunk.split("\n").map((l) => l.trim());
      if (lines.every((l) => /^[-•*]\s+/.test(l)))
        return [{ type: "list", text: lines.map((l) => l.replace(/^[-•*]\s+/, "")) }];
      if (/^#{1,3}\s+/.test(lines[0]))
        return [
          { type: "h", text: [lines[0].replace(/^#{1,3}\s+/, "")] },
          ...(lines.length > 1 ? [{ type: "p" as const, text: [lines.slice(1).join(" ")] }] : []),
        ];
      return [{ type: "p", text: [lines.join(" ")] }];
    });
}

export function SiteContentPage({
  site,
  page,
  products: supplied,
  base,
  preview = false,
  mediaUrls = {},
}: {
  site: StoreSite;
  page: SitePage;
  products: SiteProduct[];
  base: string;
  preview?: boolean;
  mediaUrls?: Record<string, string>;
}) {
  const products = productsForSite(site, supplied);
  const blocks = pageBlocks(page.body);
  const lead = blocks[0]?.type === "p" ? blocks[0].text[0] : null;
  const rest = lead ? blocks.slice(1) : blocks;
  const picks = (site.featuredIds.length
    ? site.featuredIds.flatMap((id) => products.filter((p) => p.id === id))
    : products
  ).slice(0, 4);
  const photo = site.heroImagePath
    ? (mediaUrls[siteMediaSrc(site.heroImagePath)] ?? siteMediaSrc(site.heroImagePath))
    : products.find((p) => p.image)?.image;
  const gallery = products.filter((p) => p.image && p.image !== photo).slice(0, 3);
  return (
    <main className="catalog-page">
      <section className={`catalog-page-hero ${photo ? "has-photo" : ""}`}>
        <div className="catalog-page-hero-copy">
          <span className="catalog-eyebrow">{site.name}</span>
          <h1>{page.title}</h1>
          {lead && <p>{lead}</p>}
        </div>
        {photo && (
          <div className="catalog-page-hero-media">
            <Image src={photo} alt="" width={1200} height={1400} sizes="(max-width:800px) 92vw, 45vw" preload unoptimized={preview} />
          </div>
        )}
      </section>
      {rest.length > 0 && (
        <article className="catalog-page-body">
          {rest.map((block, i) =>
            block.type === "h" ? (
              <h2 key={i}>{block.text[0]}</h2>
            ) : block.type === "list" ? (
              <ul key={i}>
                {block.text.map((item, j) => (
                  <li key={j}>{item}</li>
                ))}
              </ul>
            ) : (
              <p key={i}>{block.text[0]}</p>
            ),
          )}
        </article>
      )}
      {gallery.length >= 2 && (
        <section className="catalog-page-gallery" aria-hidden="true">
          {gallery.map((p) => (
            <div key={p.id}>
              <Image src={p.image!} alt="" width={600} height={750} sizes="(max-width:800px) 46vw, 30vw" unoptimized={preview} />
            </div>
          ))}
        </section>
      )}
      {picks.length > 0 && (
        <section className="catalog-section">
          <div className="catalog-section-title">
            <div>
              <h2>Shop {site.name}</h2>
            </div>
            {site.mode === "catalog" && (
              <Link className="catalog-link" href={`${base}/shop`}>
                View all <ArrowRight size={16} />
              </Link>
            )}
          </div>
          <div className="catalog-grid">
            {picks.map((p) => (
              <ProductCard key={p.id} product={p} preview={preview} />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

const anchor = (heading: string) =>
  heading.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function SiteLegalPage({
  site,
  kind,
  doc,
  base,
  support,
  updated,
  extra,
  titles = LEGAL_TITLES,
}: {
  site: StoreSite;
  kind: LegalKind;
  doc: LegalDocument;
  base: string;
  support: string;
  updated: string;
  /** Anything the store adds after the policy text, such as ad choices. */
  extra?: React.ReactNode;
  titles?: Record<LegalKind, string>;
}) {
  return (
    <main className="catalog-legal">
      <header className="catalog-legal-head">
        <span className="catalog-eyebrow">{site.name} · Help & policies</span>
        <h1>{doc.title}</h1>
        <p>Last updated {updated}</p>
      </header>
      <div className="catalog-legal-grid">
        <nav className="catalog-legal-nav" aria-label="Help and policies">
          {LEGAL_KINDS.map((other) => (
            <Link key={other} href={`${base}/${other}`} aria-current={other === kind ? "page" : undefined}>
              {titles[other]}
            </Link>
          ))}
        </nav>
        <article className="catalog-legal-doc">
          <div className="catalog-legal-summary">
            <ShieldCheck size={20} aria-hidden="true" />
            <p>{doc.intro}</p>
          </div>
          {doc.sections.length > 2 && (
            <nav className="catalog-legal-toc" aria-label="On this page">
              <strong>On this page</strong>
              <ol>
                {doc.sections.map((section) => (
                  <li key={section.heading}>
                    <a href={`#${anchor(section.heading)}`}>{section.heading}</a>
                  </li>
                ))}
              </ol>
            </nav>
          )}
          {doc.sections.map((section) => (
            <section key={section.heading} id={anchor(section.heading)}>
              <h2>{section.heading}</h2>
              {section.paragraphs.map((paragraph, i) => (
                <p key={i}>{paragraph}</p>
              ))}
              {section.table && section.table.length > 1 && (
                <div className="catalog-legal-table">
                  <table>
                    <thead><tr>{section.table[0].map((cell) => <th scope="col" key={cell}>{cell}</th>)}</tr></thead>
                    <tbody>{section.table.slice(1).map((row, r) => <tr key={r}>{row.map((cell, c) => c === 0 ? <th scope="row" key={c}>{cell}</th> : <td key={c}>{cell}</td>)}</tr>)}</tbody>
                  </table>
                </div>
              )}
            </section>
          ))}
          {extra}
          <aside className="catalog-legal-contact">
            <Mail size={20} aria-hidden="true" />
            <div>
              <strong>Still have a question?</strong>
              <p>
                Email <a href={`mailto:${support}`}>{support}</a> and we&apos;ll get back to you.
              </p>
            </div>
          </aside>
        </article>
      </div>
    </main>
  );
}
