import { platformFeatures } from "@/lib/platform-features";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { NavSection } from "@/components/admin-nav";
import { NewStoreForm } from "@/components/store-editor/new-store-form";
import { listResearch } from "@/lib/research";
import { THEMES, type ThemeId } from "@/lib/store-themes";
import "../../../store-editor.css";

export const dynamic = "force-dynamic";
export default async function NewStorePage({
  searchParams,
}: {
  searchParams: Promise<{ storefront?: string; theme?: string }>;
}) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const { storefront, theme } = await searchParams;
  const initialTheme = THEMES.includes(theme as ThemeId) ? (theme as ThemeId) : undefined;
  const { assertStorefrontProductTarget } = await import("@/lib/storefronts");
  const storefrontId =
    (await assertStorefrontProductTarget(storeId, storefront)) ?? undefined;
  const { flags } = await platformFeatures();
  const research = flags.research ? await listResearch(storeId) : [];
  // Physical ideas that are still in play and don't have a store yet.
  const ideas = research
    .filter(
      (idea) =>
        idea.kind !== "digital" &&
        !idea.store_product_id &&
        idea.stage !== "rejected",
    )
    .map((idea) => ({ id: idea.id, title: idea.title, stage: idea.stage }));
  return (
    <>
      <NavSection href={storefrontId ? "/admin/site" : "/admin/stores"} />
      <Link
        href={storefrontId ? `/admin/site/${storefrontId}` : "/admin/stores"}
        className="back-link"
      >
        <ArrowLeft size={15} />{" "}
        {storefrontId ? "Back to storefront" : "All single-product stores"}
      </Link>
      <div className="admin-page-heading">
        <div>
          <span className="eyebrow">YOUR NEXT GOOD PRODUCT</span>
          <h1>New physical product</h1>
          <p>
            Add your product, its options and delivery details.
            {flags.storefronts && " Your storefront brings it all together."}
          </p>
        </div>
      </div>
      <NewStoreForm
        ideas={ideas}
        storefrontId={storefrontId}
        storefrontsEnabled={flags.storefronts}
        initialTheme={initialTheme}
      />
    </>
  );
}
