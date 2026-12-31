import Link from "next/link";
import { Mail, ShieldCheck } from "lucide-react";
import type { StoreSite } from "@/lib/store-site";
import { LEGAL_KINDS, LEGAL_TITLES, type LegalDocument, type LegalKind } from "@/lib/site-legal";

// Storefront policy pages, in the store's own look, plus the content pages (content-page.tsx).

export { SiteContentPage } from "./content-page";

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
  extraLink,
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
  /** That part's own line in "On this page". */
  extraLink?: { href: string; label: string };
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
                {extraLink && <li><a href={extraLink.href}>{extraLink.label}</a></li>}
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
