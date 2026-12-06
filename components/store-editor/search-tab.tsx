"use client";
import { Search } from "lucide-react";
import { SearchChecklist, SearchConsoleSetup, SearchSettings, ShoppingFeedSetup } from "@/components/seo/search-settings";
import { seoChecks, snippet, type SeoSettings } from "@/lib/seo-settings";
import { ImagePathField, MediaThumb } from "./media";
import { InstallAppButton } from "@/components/apps-view";
import { APPS, type AppKey } from "@/lib/apps";
import type { Draft } from "./draft";

/** The product page's title and description on Google, its photo when shared, and whether it's listed. */
export function SearchTab({ draft, update, url, apps, searchConsole }: {
  draft: Draft;
  update: (change: (current: Draft) => Draft) => void;
  /** Where shoppers find the page. */
  url: string;
  /** Installed apps; null when unknown (the tab then stays open). */
  apps: readonly AppKey[] | null;
  /** A single-product store's own address, to connect it to Google Search Console. */
  searchConsole?: { address: string; published: boolean; feedUrl?: string };
}) {
  const hero = draft.page.sections.find((section) => section.type === "hero");
  const media = hero?.type === "hero" ? hero.data.media : [];
  const brand = draft.brand.name.trim();
  const auto = {
    title: !brand || brand === draft.name ? draft.name : `${draft.name} | ${brand}`,
    description: snippet(draft.tagline || (hero?.type === "hero" ? hero.data.subheadline : "")),
  };
  const seo = draft.page.seo;
  const locked = !!apps && !apps.includes("seo");
  const photosWithoutAlt = media.filter((item) => item.kind === "image" && !item.alt.trim()).length;
  const issues = seoChecks([{
    label: "This page",
    where: "search",
    title: seo?.title || auto.title,
    description: seo?.description || auto.description,
    hidden: seo?.hidden,
    photosWithoutAlt,
  }]);
  const describe = (path: string, alt: string) =>
    update((current) => ({
      ...current,
      page: {
        ...current.page,
        sections: current.page.sections.map((section) =>
          section.type === "hero"
            ? { ...section, data: { ...section.data, media: section.data.media.map((item) => (item.path === path ? { ...item, alt } : item)) } }
            : section,
        ),
      },
    }));
  const photos = media.filter((item) => item.kind === "image");
  const set = (next: SeoSettings | undefined) =>
    update((current) => {
      const page = { ...current.page };
      if (next && Object.values(next).some(Boolean)) page.seo = next;
      else delete page.seo;
      return { ...current, page };
    });
  return (
    <section className="workspace-panel form-panel">
      <div className="form-section-heading">
        <span className="step-number"><Search size={15} aria-hidden /></span>
        <div>
          <h2>Search & sharing</h2>
          <p>
            {locked
              ? "This page is already search-ready: Google gets a title and description made from the product's name and tagline."
              : "Your page already has a title and description made from the product's name and tagline. Write your own where you can say it better."}
          </p>
        </div>
      </div>
      {locked ? (
        <div className="builder-app-offer">
          <p>
            <strong>{APPS.seo.name}</strong> is an app. {APPS.seo.tagline}
          </p>
          <InstallAppButton app="seo" />
        </div>
      ) : (
        <>
          <SearchChecklist issues={issues} />
          <div className="seo-page-list" style={{ marginTop: 18 }}>
            <SearchSettings
              label="This page"
              siteName={brand || draft.name}
              url={url}
              auto={auto}
              value={seo}
              onChange={set}
              image={
                <ImagePathField
                  label="Photo for shared links"
                  value={seo?.image ?? null}
                  onChange={(image) => set({ ...seo, image: image ?? undefined })}
                />
              }
            />
          </div>
          {photos.length > 0 && (
            <div className="seo-photos">
              <h3>Describe your photos</h3>
              <p className="field-help">
                A few words on what each photo shows, like “Sage linen shirt, front view”. Google Images
                reads them, and so do screen readers for shoppers who can&apos;t see the photos.
              </p>
              <ul>
                {photos.map((item, index) => (
                  <li key={item.path}>
                    <MediaThumb path={item.path} sizes="64px" alt={item.alt} />
                    <input
                      aria-label={`Description of photo ${index + 1}`}
                      value={item.alt}
                      maxLength={160}
                      placeholder="What the photo shows"
                      onChange={(event) => describe(item.path, event.target.value)}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {searchConsole && (
            <>
              <h3 className="seo-section-title">Connect Google Search Console</h3>
              <p className="field-help">
                Free from Google: see which searches bring shoppers to your store, and ask Google
                to read changes sooner.
              </p>
              <SearchConsoleSetup
                address={searchConsole.address}
                value={draft.page.googleVerification}
                published={searchConsole.published}
                what="store"
                onChange={(googleVerification) =>
                  update((current) => {
                    const page = { ...current.page };
                    if (googleVerification) page.googleVerification = googleVerification;
                    else delete page.googleVerification;
                    return { ...current, page };
                  })
                }
              />
              {searchConsole.feedUrl && (
                <>
                  <h3 className="seo-section-title">List your product on Google Shopping</h3>
                  <p className="field-help">
                    Free listings put your product, with photo and price, in Google&apos;s Shopping tab and
                    image results.
                  </p>
                  <ShoppingFeedSetup address={searchConsole.address} feedUrl={searchConsole.feedUrl} published={searchConsole.published} what="store" />
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
