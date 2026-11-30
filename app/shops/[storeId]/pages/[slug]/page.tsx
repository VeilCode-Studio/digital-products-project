import { notFound } from "next/navigation";
import { publishedSite } from "@/lib/store-sites";
import { STORE_UUID } from "@/lib/storefront-paths";
export const dynamic = "force-dynamic";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ storeId: string; slug: string }>;
}) {
  const { storeId, slug } = await params;
  const site = STORE_UUID.test(storeId) ? await publishedSite(storeId) : null;
  const page = site?.pages.find((p) => p.slug === slug);
  return {
    title: page ? `${page.title} — ${site?.name}` : "Page",
    description: page?.body.slice(0, 160),
  };
}
export default async function Content({
  params,
}: {
  params: Promise<{ storeId: string; slug: string }>;
}) {
  const { storeId, slug } = await params;
  if (!STORE_UUID.test(storeId)) notFound();
  const site = await publishedSite(storeId),
    page = site?.pages.find((p) => p.slug === slug);
  if (!page) notFound();
  return (
    <main className="catalog-page-copy">
      <span className="catalog-eyebrow">{site!.name}</span>
      <h1>{page.title}</h1>
      <p>{page.body}</p>
    </main>
  );
}
