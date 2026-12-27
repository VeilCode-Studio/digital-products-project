/* eslint-disable @next/next/no-img-element -- ImageResponse draws plain <img> elements into a PNG; next/image doesn't apply. */
import { ImageResponse } from "next/og";
import { getSupabase } from "@/lib/supabase";
import { shopperApps } from "@/lib/workspace-apps";
import { storeOnline } from "@/lib/store-availability";
import { listStorefronts, publishedSite } from "@/lib/storefronts";
import { parseBrand } from "@/lib/store-themes";
import { getEnv } from "@/lib/env";
import { parseStorePage } from "@/lib/store-page";
import { storefrontMediaBase } from "@/lib/storefront";
import { PIN_STYLES, type PinStyle } from "@/lib/pinterest-shared";

// A 1000 × 1500 Pin picture for a published product (Pinterest's recommended 2:3): a storefront product,
// a single-product store or a digital product, in one of
// three distinct designs, so a merchant has more than one fresh picture per product without copying a
// mockup. Pinterest downloads it when an approved Pin is published. Only for workspaces with the
// Pinterest app; nothing private is drawn: the product's public name, tagline, price, photo and store name.

export const runtime = "nodejs";
const SIZE = { width: 1000, height: 1500 };

async function photoData(url: string | undefined) {
  if (!url) return null;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    const type = response.headers.get("content-type") ?? "";
    // The renderer reads PNG and JPEG; other formats fall back to the next photo or a text design.
    if (!response.ok || !/^image\/(png|jpe?g)$/.test(type)) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 6_000_000) return null;
    return `data:${type};base64,${bytes.toString("base64")}`;
  } catch {
    return null;
  }
}

const money = (minor: number, currency: string) => {
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(minor / 100); } catch { return `${(minor / 100).toFixed(2)} ${currency.toUpperCase()}`; }
};

export async function GET(req: Request, { params }: { params: Promise<{ productId: string }> }) {
  const { productId } = await params;
  const styleParam = new URL(req.url).searchParams.get("style");
  const style: PinStyle = (PIN_STYLES as readonly string[]).includes(styleParam ?? "") ? (styleParam as PinStyle) : "card";
  if (!/^[\w-]{1,80}$/.test(productId)) return new Response("Not found", { status: 404 });
  const db = getSupabase();
  const { data: product } = await db.from("products").select("id,store_id,storefront_id,name,tagline,currency,page,kind,brand,price_amount,cover_path,revision")
    .eq("id", productId).eq("status", "published").is("deleted_at", null).maybeSingle();
  const row = product as {
    id: string; store_id: string; storefront_id: string | null; name: string; tagline: string | null; currency: string; page: unknown; kind: string;
    brand: unknown; price_amount: number | null; cover_path: string | null; revision: number;
  } | null;
  if (!row || !(await shopperApps(row.store_id)).includes("pinterest") || !(await storeOnline(row.store_id)))
    return new Response("Not found", { status: 404 });
  // The brand line: the storefront the product is listed on, else the single-product store's brand.
  let brandName = "";
  if (row.storefront_id) {
    const site = await publishedSite(row.store_id, row.storefront_id).catch(() => null);
    if (!site || !site.productIds.includes(row.id)) return new Response("Not found", { status: 404 });
    brandName = site.name;
  } else {
    for (const front of (await listStorefronts(row.store_id)).filter((f) => f.site_published).slice(0, 10)) {
      const site = await publishedSite(row.store_id, front.id).catch(() => null);
      if (site?.productIds.includes(row.id)) { brandName = site.name; break; }
    }
    if (!brandName && row.kind === "physical") {
      try { brandName = parseBrand(row.brand, row.store_id, row.id).name; } catch { /* the name below stands in */ }
    }
    if (!brandName) brandName = row.kind === "digital" ? "Digital download" : row.name;
  }

  const { data: variants } = row.kind === "physical"
    ? await db.from("product_variants").select("price_amount,image_path").eq("product_id", row.id).eq("store_id", row.store_id).eq("active", true)
    : { data: [] };
  const list = (variants ?? []) as { price_amount: number; image_path: string | null }[];
  const price = row.kind === "digital" ? row.price_amount : list.length ? Math.min(...list.map((v) => v.price_amount)) : null;
  let photos: string[] = row.kind === "digital" && row.cover_path
    ? [new URL(`/api/products/${encodeURIComponent(row.id)}/cover/${row.revision}`, getEnv().APP_URL).toString()]
    : [];
  let subheadline = "";
  if (row.kind === "physical") try {
    const hero = parseStorePage(row.page, row.store_id, row.id).sections.find((section) => section.type === "hero");
    if (hero?.type === "hero") {
      photos = hero.data.media.filter((item) => item.kind === "image").map((item) => storefrontMediaBase() + item.path);
      subheadline = hero.data.subheadline;
    }
  } catch { /* a page that doesn't read still has variant photos */ }
  for (const v of list) if (v.image_path?.startsWith(`${row.store_id}/${row.id}/`)) photos.push(storefrontMediaBase() + v.image_path);
  let photo: string | null = null;
  for (const url of [...new Set(photos)].slice(0, 4)) { photo = await photoData(url); if (photo) break; }

  const name = row.name.slice(0, 90);
  const line = (row.tagline || subheadline || "").replace(/\s+/g, " ").trim().slice(0, 120);
  const priceText = price !== null ? money(price, row.currency) : "";
  const brand = brandName.slice(0, 60);

  const card = (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#f5f1ea", color: "#1a1a1a" }}>
      <div style={{ width: 1000, height: 1060, display: "flex", alignItems: "center", justifyContent: "center", background: "#ffffff" }}>
        {photo ? <img src={photo} width={1000} height={1060} style={{ objectFit: "cover" }} alt="" /> : <div style={{ fontSize: 120, fontWeight: 800, padding: 60, textAlign: "center" }}>{name}</div>}
      </div>
      <div style={{ display: "flex", flexDirection: "column", padding: "44px 60px", gap: 14 }}>
        <div style={{ fontSize: 26, letterSpacing: 4, textTransform: "uppercase", color: "#6b6258" }}>{brand}</div>
        <div style={{ fontSize: 58, fontWeight: 800, lineHeight: 1.08 }}>{name}</div>
        {priceText ? <div style={{ fontSize: 40, fontWeight: 600, color: "#3b5bdb" }}>{priceText}</div> : null}
      </div>
    </div>
  );
  const photoStyle = (
    <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: "#222" }}>
      {photo ? <img src={photo} width={1000} height={1500} style={{ objectFit: "cover", position: "absolute", top: 0, left: 0 }} alt="" /> : null}
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, display: "flex", flexDirection: "column", padding: "70px 60px 64px", gap: 12, background: "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.78) 45%)", color: "#fff" }}>
        <div style={{ fontSize: 64, fontWeight: 800, lineHeight: 1.05 }}>{name}</div>
        {line ? <div style={{ fontSize: 32, opacity: 0.9 }}>{line}</div> : null}
        <div style={{ fontSize: 26, letterSpacing: 4, textTransform: "uppercase", opacity: 0.85, marginTop: 10 }}>{[brand, priceText].filter(Boolean).join("  ·  ")}</div>
      </div>
    </div>
  );
  const headline = (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#16181d", color: "#fff", padding: "80px 64px", gap: 40 }}>
      <div style={{ fontSize: 80, fontWeight: 800, lineHeight: 1.02 }}>{line || name}</div>
      <div style={{ display: "flex", flex: 1, borderRadius: 36, overflow: "hidden", background: "#f2f2f2" }}>
        {photo ? <img src={photo} width={872} height={900} style={{ objectFit: "cover" }} alt="" /> : null}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 30 }}>
        <span>{line ? name.slice(0, 40) : brand}</span>
        <span style={{ fontWeight: 700 }}>{priceText}</span>
      </div>
    </div>
  );
  return new ImageResponse(style === "photo" ? photoStyle : style === "headline" ? headline : card, {
    ...SIZE,
    headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400", "X-Robots-Tag": "noindex" },
  });
}
