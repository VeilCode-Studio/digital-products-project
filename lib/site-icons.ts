import "server-only";
import { createHash } from "node:crypto";
import type { Metadata } from "next";
import { ImageResponse } from "next/og";
import { createElement } from "react";
import sharp from "sharp";
import { getSupabase } from "./supabase";
import { parseStoreSite, type StoreSite } from "./store-site";
import type { Brand } from "./store-themes";

// Every brand gets its own browser-tab icon, never PodStore's: the icon its owner uploaded, else its logo,
// else a monogram (the first letter of its name on its accent colour). Icons are small PNGs made once per
// version and cached at the edge (app/api/site-icon).

export type IconKind = "site" | "store" | "shop";
/** What an icon is drawn from. */
export type IconSource = { path: string | null; name: string; accent: string };
/** Browser tabs, Android home screens, and Apple home screens. */
export const ICON_SIZES = [32, 180, 192] as const;
export type IconSize = (typeof ICON_SIZES)[number];
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
const HEX = /^#[0-9a-f]{6}$/i;
const DEFAULT_ACCENT = "#111111";

export const siteIconSource = (site: StoreSite): IconSource => ({
  path: site.faviconPath ?? site.logoPath,
  name: site.name,
  accent: site.look.accent,
});
export const brandIconSource = (brand: Partial<Brand>, productName: string): IconSource => ({
  path: brand.faviconPath ?? brand.logoPath ?? null,
  name: brand.name || productName,
  accent: brand.accent ?? DEFAULT_ACCENT,
});

/** A workspace shop without a storefront: its name's monogram. */
export const shopIconSource = (name: string): IconSource => ({ path: null, name: name || "Store", accent: DEFAULT_ACCENT });

/** Changes whenever what the icon is drawn from changes, so browsers never keep an old one. */
export const iconVersion = (source: IconSource) =>
  createHash("sha256").update(`${source.path ?? ""}|${source.name}|${source.accent}`).digest("hex").slice(0, 12);

/** The icon tags for a brand's pages; they replace PodStore's own icons (app/layout.tsx). */
export function iconMetadata(kind: IconKind, id: string, source: IconSource): Metadata["icons"] {
  const base = `/api/site-icon/${kind}/${id}/${iconVersion(source)}`;
  return {
    icon: [
      { url: `${base}/32`, sizes: "32x32", type: "image/png" },
      { url: `${base}/192`, sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: `${base}/180`, sizes: "180x180", type: "image/png" }],
  };
}

/** The letter a monogram shows: the first letter or digit of the name. */
export function monogramLetter(name: string) {
  const match = /[\p{L}\p{N}]/u.exec(name);
  return (match?.[0] ?? "S").toLocaleUpperCase();
}

/** Black or white, whichever reads better on the colour. */
export function inkOn(hex: string) {
  const value = HEX.test(hex) ? hex : DEFAULT_ACCENT;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(value.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#111111" : "#ffffff";
}

/** What a published brand's icon is drawn from, with the folder its images must sit in. */
async function resolve(kind: IconKind, id: string): Promise<{ source: IconSource; folder: string } | null> {
  const db = getSupabase();
  if (kind === "site") {
    const { data } = await db.from("storefronts").select("store_id,site_published,deleted_at").eq("id", id).maybeSingle();
    if (!data?.site_published || data.deleted_at) return null;
    try {
      return { source: siteIconSource(parseStoreSite(data.site_published)), folder: `${data.store_id}/site/` };
    } catch {
      return null;
    }
  }
  if (kind === "store") {
    const { data } = await db.from("products").select("id,store_id,name,brand,kind,status,deleted_at").eq("id", id).maybeSingle();
    if (!data || data.kind !== "physical" || data.status !== "published" || data.deleted_at) return null;
    return { source: brandIconSource((data.brand ?? {}) as Partial<Brand>, data.name), folder: `${data.store_id}/${data.id}/` };
  }
  const { data } = await db.from("stores").select("id,name").eq("id", id).maybeSingle();
  return data ? { source: shopIconSource(data.name), folder: `${data.id}/` } : null;
}

async function photoIcon(path: string, size: IconSize) {
  const { data, error } = await getSupabase().storage.from("storefront").download(path);
  if (error || !data || data.size > MAX_SOURCE_BYTES) return null;
  try {
    // Tabs keep a transparent background; home screens show transparency as black, so they get white.
    const tab = size === 32;
    const image = sharp(Buffer.from(await data.arrayBuffer()), { limitInputPixels: 50_000_000 })
      .rotate()
      .resize({ width: size, height: size, fit: "contain", background: { r: 255, g: 255, b: 255, alpha: tab ? 0 : 1 } });
    return await (tab ? image : image.flatten({ background: "#ffffff" })).png().toBuffer();
  } catch {
    return null;
  }
}

/** A letter on the brand's colour. Drawn by next/og, which brings its own font. */
export async function monogramIcon(source: Pick<IconSource, "name" | "accent">, size: IconSize) {
  const accent = HEX.test(source.accent) ? source.accent : DEFAULT_ACCENT;
  const tab = size === 32;
  const element = createElement(
    "div",
    {
      style: {
        width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
        background: accent, color: inkOn(accent), borderRadius: tab ? size * 0.22 : 0,
        fontSize: size * 0.62, fontWeight: 700, lineHeight: 1,
      },
    },
    monogramLetter(source.name),
  );
  const response = new ImageResponse(element, { width: size, height: size });
  return Buffer.from(await response.arrayBuffer());
}

/** A published brand's icon as a PNG, or null when there is no such brand. */
export async function siteIcon(kind: IconKind, id: string, size: IconSize) {
  const found = await resolve(kind, id);
  if (!found) return null;
  const { source, folder } = found;
  const photo = source.path && source.path.startsWith(folder) && !source.path.includes("..") ? await photoIcon(source.path, size) : null;
  return photo ?? (await monogramIcon(source, size));
}
