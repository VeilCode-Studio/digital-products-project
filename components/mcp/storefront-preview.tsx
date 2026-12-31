import { createRoot } from "react-dom/client";
import { useState } from "react";
import { App } from "@modelcontextprotocol/ext-apps";
import { SiteFrame, SiteHome, SiteShop } from "../catalog/site-view";
import { SiteContentPage } from "../catalog/content-page";
import type { PlacedReviews } from "../../lib/review-refs";
import { setPreviewImages, default as PreviewImage } from "./preview-image";
import type { StoreSite, SiteProduct } from "../../lib/store-site";
import { Button } from "../ui/button";
import "../catalog/catalog-site.css";
import "./storefront-preview.css";

type Preview = {
  site: StoreSite;
  products: SiteProduct[];
  imageUrls: Record<string, string>;
  reviews?: PlacedReviews;
  revision: number;
  version: "draft" | "published";
  storeId: string;
  storefrontId?: string;
  editorUrl: string;
};
const app = new App(
  { name: "PodStore storefront preview", version: "1.0.0" },
  {},
  { autoResize: true },
);
const root = createRoot(document.getElementById("root")!);
function View({ data }: { data: Preview }) {
  const [path, setPath] = useState("/"),
    [phone, setPhone] = useState(false),
    [notice, setNotice] = useState("");
  const { site, products } = data;
  const collection = site.collections.find(
      (c) => path === `/collections/${c.slug}`,
    ),
    page = site.pages.find((p) => path === `/pages/${p.slug}`),
    product = products.find((p) => p.href === path);
  return (
    <div className="mcp-preview">
      <header className="mcp-preview-toolbar">
        <div>
          <strong>{site.name}</strong>
          <small>
            {data.version === "draft"
              ? "Private draft"
              : "Published storefront"}{" "}
            · revision {data.revision}
          </small>
        </div>
        <div>
          <Button variant="outline" onClick={() => setPhone(!phone)}>
            {phone ? "Desktop view" : "Phone view"}
          </Button>
          <Button
            variant="outline"
            onClick={async () => {
              try {
                const r = await app.callServerTool({
                  name: "preview_storefront",
                  arguments: {
                    version: data.version,
                    storefront_id: data.storefrontId,
                  },
                });
                receive(r);
              } catch {
                setNotice(
                  "The preview could not refresh. Ask your assistant to preview the store again.",
                );
              }
            }}
          >
            Refresh
          </Button>
        </div>
      </header>
      <p className="mcp-preview-note">
        Browse your design here. Checkout is disabled in this preview.
      </p>
      {notice && (
        <p role="status" className="mcp-preview-note">
          {notice}
        </p>
      )}
      <div
        className={`mcp-preview-canvas ${phone ? "is-phone" : ""}`}
        onClick={(e) => {
          if (!(e.target instanceof Element)) return;
          const a = e.target.closest("a");
          if (a) {
            e.preventDefault();
            const link = a.getAttribute("href") ?? "/";
            // A review links to its product's page (/p/<slug>?review=…#review-…).
            const href = link.includes("review=") ? link.split(/[?#]/)[0] : link;
            if (href.includes("#")) {
              document
                .getElementById(href.split("#")[1])
                ?.scrollIntoView({ behavior: "smooth" });
              return;
            }
            if (
              href === "/" ||
              href.split("?")[0] === "/shop" ||
              site.pages.some((p) => href === `/pages/${p.slug}`) ||
              site.collections.some((c) => href === `/collections/${c.slug}`) ||
              products.some((p) => p.href === href)
            ) {
              setPath(href);
              setNotice("");
            } else
              setNotice(
                "This supporting page is available on the published storefront.",
              );
          }
          if (e.target.closest(".catalog-bag"))
            setNotice("Checkout is disabled in the assistant preview.");
        }}
      >
        <SiteFrame key={path} site={site} base="" products={products} preview current={path}>
          {page ? (
            <SiteContentPage site={site} page={page} products={products} base="" preview reviews={data.reviews} />
          ) : product ? (
            <main className="mcp-preview-product">
              <Button variant="outline" onClick={() => setPath("/shop")}>
                Back to products
              </Button>
              {product.image && (
                <PreviewImage
                  src={product.image}
                  alt={product.name}
                  width={600}
                  height={750}
                />
              )}
              <h1>{product.name}</h1>
              <p>{product.tagline}</p>
              <strong>
                {product.price === null
                  ? "Price not set"
                  : new Intl.NumberFormat("en", {
                      style: "currency",
                      currency: product.currency,
                    }).format(product.price / 100)}
              </strong>
              {product.variants.length > 0 && (
                <p>{product.variants.map((v) => v.label).join(" · ")}</p>
              )}
              <p>Product preview · checkout is disabled here.</p>
            </main>
          ) : collection || path.split("?")[0] === "/shop" ? (
            <SiteShop
              key={path}
              site={site}
              products={products}
              initialQuery={new URLSearchParams(path.split("?")[1]).get("q") ?? ""}
              collection={collection?.slug}
              preview
            />
          ) : (
            <SiteHome site={site} products={products} base="" preview reviews={data.reviews} />
          )}
        </SiteFrame>
      </div>
    </div>
  );
}
function receive(result: {
  _meta?: Record<string, unknown>;
  isError?: boolean;
  content?: unknown[];
}) {
  const data = result._meta?.storefrontPreview as Preview | undefined;
  if (!data?.site || !Array.isArray(data.products)) {
    root.render(
      <p className="mcp-preview-note">
        The preview is unavailable. Ask your assistant to run preview_storefront
        again.
      </p>,
    );
    return;
  }
  setPreviewImages(data.imageUrls ?? {});
  root.render(
    <View
      key={`${data.storeId}:${data.revision}:${data.version}`}
      data={data}
    />,
  );
}
app.ontoolresult = receive;
root.render(
  <p className="mcp-preview-note" role="status">
    Preparing your storefront preview…
  </p>,
);
app
  .connect()
  .catch(() =>
    root.render(
      <p className="mcp-preview-note">
        Open this preview through an assistant that supports MCP Apps.
      </p>,
    ),
  );
