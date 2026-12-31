import { headers } from "next/headers";
import { getEnv } from "@/lib/env";
import { choiceFrom, joinChoices, mustAsk, siteKey, type SitePlace } from "@/lib/visitor";
import { PrivacyChoicesControl, VisitorTracker } from "./visitor-client";
import "./visitor.css";

/** What the request says about this visitor: whether to ask them, their answer so far, and how they got here. */
async function visitor(place: SitePlace) {
  const given = await headers();
  const ask = mustAsk(given.get("x-vercel-ip-country"));
  const choice = choiceFrom(given.get("cookie"), siteKey(place)) ?? (ask && given.get("sec-gpc") === "1" ? "no" as const : null);
  return { given, ask, choice };
}
export const adNames = (ads: string[]) => ads.length ? ads.join(", ").replace(/, ([^,]*)$/, " and $1") : null;

/** Whether this visitor must be asked before a store's ad pixels load (lib/tiktok-pixel.ts). */
export async function pixelGate(place: SitePlace) {
  return { key: siteKey(place), ask: mustAsk((await headers()).get("x-vercel-ip-country")) };
}

/** Counts visits to a live store and, in the UK and EU, asks first. Once per page: never on drafts or previews. */
export async function StoreVisitor({ storeId, storefrontId, name, ads = [], privacyHref }: SitePlace & { name: string; ads?: string[]; privacyHref: string }) {
  const place = { storeId, storefrontId }, { given, ask, choice } = await visitor(place);
  const from = given.get("sec-fetch-site");
  return <VisitorTracker site={{ ...place, ask, landing: from === "none" || from === "cross-site" || from === "same-site" }}
    platform={given.get("host") === new URL(getEnv().APP_URL).host} name={name} ads={adNames(ads)} privacyHref={privacyHref} choice={choice} />;
}

/** The section every store's privacy page carries, where a visitor can change their mind. */
export async function PrivacyChoices({ storeId, storefrontId, also, ads = [], className }: SitePlace & { also?: SitePlace; ads?: string[]; className?: string }) {
  const place = { storeId, storefrontId }, { ask, choice: main } = await visitor(place), names = adNames(ads);
  const choice = also ? joinChoices(main, (await visitor(also)).choice) : main;
  return (
    <section id="choices" tabIndex={-1} className={className}>
      <h2>Your privacy choices</h2>
      <p>Choose whether this store may count your visits and remember how you found it{names ? `, and share what you do here with ${names} for advertising` : ""}. Your choice applies to this store in this browser. You can shop either way.</p>
      <PrivacyChoicesControl place={place} also={also} ask={ask} ads={names} choice={choice} />
    </section>
  );
}
