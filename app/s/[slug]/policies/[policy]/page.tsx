import type { Metadata } from "next";
import { STORE_ID } from "@/lib/store-config";
import { productPath } from "@/lib/storefront-paths";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { getStorefront, type Storefront } from "@/lib/storefront";
import { buildPolicy, POLICY_KINDS, POLICY_TITLES, type PolicyKind } from "@/lib/store-policies";
import { adPlatforms } from "@/lib/store-themes";
import { StoreFrame } from "@/components/storefront/store-frame";
import { AdChoices } from "@/components/storefront/tiktok";
import { checkoutDestination } from "@/lib/domains";
import { storefrontName } from "@/lib/storefront-seo";
import { requestedPublishedSite } from "@/lib/storefront-request";
import { siteBaseForRequest } from "@/lib/site-domains";
import { previewPath, signInForPreview } from "@/lib/preview-access";
import "../../storefront.css";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string; storeId?: string; policy: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

// The owner can read a draft store's policies with ?preview=1, like the store page itself.
const loadStore = cache((slug: string, preview: boolean, storeId: string) => getStorefront(slug, { preview }, storeId));

/** Where each product policy lives among the storefront's own pages. */
const STOREFRONT_PAGE: Record<PolicyKind, string> = { shipping: "refunds", returns: "refunds", terms: "terms", privacy: "privacy", contact: "support" };

function documentFor(store: Storefront, kind: PolicyKind, brand: string) {
  return buildPolicy(kind, {
    brand, productName: store.product.name, supportEmail: store.brand.supportEmail,
    currency: store.product.currency, rates: store.shipping, policies: store.policies!, adPlatforms: adPlatforms(store.brand),
    abroad: store.delivery?.abroad, quotedUs: store.delivery?.quotedUs,
  });
}
async function load({ params, searchParams }: Params) {
  const [{ slug, storeId = STORE_ID, policy }, query] = await Promise.all([params, searchParams]);
  if (!(POLICY_KINDS as readonly string[]).includes(policy)) return null;
  const store = await loadStore(slug, query.preview === "1", storeId);
  if (!store?.policies) return null;
  // A storefront product's brand is named after the product, so the policies use the storefront's name.
  const brand = (await storefrontName(store.product.store_id, store.product.storefront_id)) ?? store.brand.name;
  return { store, kind: policy as PolicyKind, brand, preview: query.preview === "1" };
}

export async function generateMetadata(props: Params): Promise<Metadata> {
  const found = await load(props);
  if (!found) return { title: "Page not found" };
  const doc = documentFor(found.store, found.kind, found.brand);
  const destination = await checkoutDestination({ ...found.store.product, kind: "physical" });
  return {
    title: { absolute: `${doc.title} | ${found.brand}` }, description: doc.intro,
    alternates: { canonical: new URL(`${destination.base}/policies/${found.kind}`, destination.origin).toString() },
    ...(found.store.product.draft ? { robots: { index: false, follow: false } } : {}),
  };
}

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });

export default async function PolicyPage(props: Params) {
  const found = await load(props);
  if (!found) {
    const [{ slug, storeId = STORE_ID, policy }, query] = await Promise.all([props.params, props.searchParams]);
    if (query.preview === "1") await signInForPreview(previewPath(`${productPath({ store_id: storeId, kind: "physical", slug })}/policies/${policy}`, query));
    notFound();
  }
  const { store, kind, brand, preview } = found;
  const storeId = store.product.store_id ?? STORE_ID;
  if (!preview && store.product.storefront_id) {
    const site = await requestedPublishedSite(storeId).catch(() => null);
    if (site?.id === store.product.storefront_id && site.productIds.includes(store.product.id))
      redirect(`${await siteBaseForRequest(storeId)}/${STOREFRONT_PAGE[kind]}`);
  }
  const doc = documentFor(store, kind, brand);
  return (
    <StoreFrame store={store}>
      <main className="st-section st-policy">
        <article className="st-shell narrow">
          <p className="st-eyebrow">{brand}</p>
          <h1>{doc.title}</h1>
          <p className="st-lede">{doc.intro}</p>
          <p className="st-policy-updated">Last updated {dateFormat.format(new Date(doc.updatedAt))}</p>
          {kind === "privacy" && adPlatforms(store.brand).length > 0 && <section id="choices" className="st-choices-section">
            <h2>Your privacy choices</h2>
            <p>You can opt out of us sharing your information with {adPlatforms(store.brand).join(" and ")} for advertising. Your choice applies to this browser.</p>
            <AdChoices platforms={adPlatforms(store.brand).join(" and ")} />
          </section>}
          {doc.sections.map((section) => (
            <section key={section.heading}>
              <h2>{section.heading}</h2>
              {section.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
              {section.table && section.table.length > 1 && (
                <div className="st-table-wrap">
                  <table className="st-data-table">
                    <thead><tr>{section.table[0].map((cell) => <th scope="col" key={cell}>{cell}</th>)}</tr></thead>
                    <tbody>{section.table.slice(1).map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => cellIndex === 0 ? <th scope="row" key={cellIndex}>{cell}</th> : <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody>
                  </table>
                </div>
              )}
            </section>
          ))}
          <nav className="st-policy-nav" aria-label="Other policies">
            {POLICY_KINDS.filter((other) => other !== kind).map((other) => <a key={other} href={`${productPath({ ...store.product, kind: "physical" })}/policies/${other}${store.product.draft ? "?preview=1" : ""}`}>{POLICY_TITLES[other]}</a>)}
          </nav>
        </article>
      </main>
    </StoreFrame>
  );
}
