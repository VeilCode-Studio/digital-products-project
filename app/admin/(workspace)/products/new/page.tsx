import { randomUUID } from "node:crypto";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { relatedChoices } from "@/lib/related-products";
import { NavSection } from "@/components/admin-nav";
import { ProductEditor } from "@/components/product-editor";

export const dynamic = "force-dynamic";
export default async function NewProduct({
  searchParams,
}: {
  searchParams: Promise<{ storefront?: string }>;
}) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const { storefront } = await searchParams;
  const { assertStorefrontProductTarget } = await import("@/lib/storefronts");
  const storefrontId =
    (await assertStorefrontProductTarget(storeId, storefront)) ?? undefined;
  const related = await relatedChoices(null, storeId);
  return (
    <>
      <NavSection href={storefrontId ? "/admin/site" : "/admin/products"} />
      <Link
        href={storefrontId ? `/admin/site/${storefrontId}` : "/admin/products"}
        className="back-link"
      >
        <ArrowLeft size={15} />{" "}
        {storefrontId ? "Back to storefront" : "All digital products"}
      </Link>
      <div className="admin-page-heading">
        <div>
          <span className="eyebrow">FROM IDEA TO INBOX</span>
          <h1>Something worth sharing.</h1>
          <p>Give your next digital product a home.</p>
        </div>
      </div>
      <ProductEditor
        id={randomUUID()}
        product={null}
        related={related}
        storefrontId={storefrontId}
      />
    </>
  );
}
