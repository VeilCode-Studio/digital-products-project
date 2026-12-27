import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { LEGAL_KINDS, type LegalKind } from "@/lib/site-legal";
import { PLATFORM_LEGAL, PLATFORM_LEGAL_TITLES, PLATFORM_LEGAL_UPDATED, type PlatformSection } from "@/lib/platform-legal";
import { monaSans } from "@/app/studio-fonts";
import { NavSlot } from "./merchant-data";
import { MerchantFooter, MerchantNav } from "./merchant-nav";

// PodStore's own policy pages, with PodStore's header and footer. The words are fixed (lib/platform-legal.ts), so these
// pages load even when the database doesn't. Styles: .ph-legal in app/merchant-home.css.

export const platformLegalMetadata = (kind: LegalKind): Metadata => ({
  title: { absolute: `${PLATFORM_LEGAL_TITLES[kind]} | PodStore` }, description: PLATFORM_LEGAL[kind].intro, alternates: { canonical: `/${kind}` },
});

const updated = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(new Date(PLATFORM_LEGAL_UPDATED));

/** Text with [label](address) links. */
function Rich({ text }: { text: string }) {
  return text.split(/(\[[^\]]+\]\([^)\s]+\))/).map((piece, index) => {
    const link = piece.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    if (!link) return piece;
    const [, label, address] = link;
    if (address.startsWith("/")) return <Link key={index} href={address}>{label}</Link>;
    return <a key={index} href={address} {...(address.startsWith("https:") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{label}</a>;
  });
}

function Words({ paragraphs, points }: Pick<PlatformSection, "paragraphs" | "points">) {
  return <>
    {paragraphs.map((paragraph) => <p key={paragraph}><Rich text={paragraph} /></p>)}
    {points && <ul>{points.map((point) => <li key={point}><Rich text={point} /></li>)}</ul>}
  </>;
}

export function PlatformLegalPage({ kind }: { kind: LegalKind }) {
  const doc = PLATFORM_LEGAL[kind];
  return (
    <div id="ph-home" className={monaSans.variable}>
      <Suspense fallback={<MerchantNav />}><NavSlot /></Suspense>
      <main className="ph-legal">
        <nav className="ph-legal-nav" aria-label="Help and policies">
          {LEGAL_KINDS.map((other) => <Link key={other} href={`/${other}`} aria-current={other === kind ? "page" : undefined}>{PLATFORM_LEGAL_TITLES[other]}</Link>)}
          <Link href="/subscription-terms">Subscription terms</Link>
        </nav>
        <article>
          <h1>{doc.title}</h1>
          <p className="ph-legal-date">Last updated {updated}</p>
          <p className="ph-legal-intro">{doc.intro}</p>
          {doc.sections.map((section) => (
            <section key={section.heading} id={section.id}>
              <h2>{section.heading}</h2>
              <Words paragraphs={section.paragraphs} points={section.points} />
              {section.parts?.map((part) => <div key={part.heading}><h3>{part.heading}</h3><Words paragraphs={part.paragraphs} points={part.points} /></div>)}
            </section>
          ))}
        </article>
      </main>
      <MerchantFooter />
    </div>
  );
}
