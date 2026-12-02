import "server-only";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { findCompleteTheme, type CompleteTheme, type ThemeProduct } from "./complete-themes";
import { applyTemplate, findTemplate } from "./site-templates";
import { parseStoreSite, siteSlug, starterSite, type StoreSite } from "./store-site";
import { parseStorePage, starterStorePage, type Section, type StorePage } from "./store-page";
import { parseBrand } from "./store-themes";
import { createStorefront, saveStoreSite } from "./storefronts";

// Installs a complete theme (lib/complete-themes.ts) as a new draft storefront: its photos are copied
// into the workspace's own storage, its sample products are created as drafts with their galleries and
// options, and the storefront is saved with collections, pages and homepage blocks filled in. From
// then on it's an ordinary storefront the owner edits in the studio. Nothing is published.

const BUCKET = "storefront";

/** The theme's photo files ship with the app in public/themes/<id>/. */
async function themePhoto(theme: CompleteTheme, file: string) {
  if (!/^[a-z0-9-]+\.jpg$/.test(file)) throw new Error("Invalid theme photo");
  return new Uint8Array(await readFile(path.join(process.cwd(), "public", "themes", theme.id, file)));
}

async function upload(target: string, bytes: Uint8Array) {
  const { error } = await getSupabase().storage.from(BUCKET).upload(target, bytes, {
    contentType: "image/jpeg",
    cacheControl: "31536000",
    upsert: false,
  });
  if (error) throw new HttpError(503, "The theme's photos couldn't be copied. Please try again.");
  return target;
}

function productPage(theme: CompleteTheme, product: ThemeProduct, gallery: { path: string; alt: string }[], storeId: string, productId: string): StorePage {
  const page = starterStorePage();
  const sections = page.sections.map((section): Section => {
    switch (section.type) {
      case "announcement":
        return { ...section, data: { ...section.data, text: theme.badges[0] } };
      case "hero":
        return {
          ...section,
          data: {
            ...section.data,
            headline: product.headline,
            subheadline: product.description,
            media: gallery.map((photo) => ({ path: photo.path, kind: "image", alt: photo.alt, poster: null })),
            highlights: product.highlights.slice(0, 6),
            badges: theme.badges.slice(0, 4),
          },
        };
      case "benefits":
        return { ...section, data: { ...section.data, items: product.benefits.map((b) => ({ ...b, icon: b.icon as never })) } };
      case "features":
        // Off until the owner writes their own feature rows.
        return { ...section, enabled: false };
      case "specs":
        return { ...section, enabled: product.specs.length > 0, data: { ...section.data, rows: product.specs } };
      case "reviews":
        // Reviews must come from real customers, so the block starts hidden and empty.
        return { ...section, enabled: false, data: { ...section.data, items: [] } };
      case "guarantee":
        return { ...section, data: { ...section.data, text: theme.guarantee } };
      case "faq":
        return { ...section, data: { ...section.data, items: product.faq } };
      case "final_cta":
        return { ...section, data: { ...section.data, headline: product.headline, text: product.tagline } };
      default:
        return section;
    }
  });
  return parseStorePage({ ...page, sections }, storeId, productId);
}

export async function installTheme(storeId: string, ownerId: string, themeId: unknown) {
  const theme = findCompleteTheme(themeId);
  const template = theme && findTemplate(theme.template);
  if (!theme || !template) throw new HttpError(400, "Choose a theme to install.");
  const db = getSupabase();

  const created = await createStorefront(storeId, ownerId, { name: theme.storeName, mode: "catalog" });
  const productIds: string[] = [];
  try {
    // Photos used by the storefront itself (hero, story, banner, collection tiles), uploaded once each.
    const sitePhotos = new Map<string, string>();
    const sitePhoto = async (file: string) => {
      const known = sitePhotos.get(file);
      if (known) return known;
      const saved = await upload(`${storeId}/site/${randomUUID()}.jpg`, await themePhoto(theme, file));
      sitePhotos.set(file, saved);
      return saved;
    };

    const [profiles, taken] = await Promise.all([
      db.from("shipping_profiles").select("id").eq("store_id", storeId).order("created_at").limit(1),
      db.from("products").select("slug").eq("store_id", storeId),
    ]);
    if (profiles.error || taken.error) throw new HttpError(503, "Your workspace couldn't be read. Please try again.");
    const slugs = new Set(((taken.data ?? []) as { slug: string }[]).map((row) => row.slug));
    const shippingProfileId = (profiles.data as { id: string }[] | null)?.[0]?.id ?? null;

    const byKey = new Map<string, string>();
    for (const product of theme.products) {
      const id = randomUUID();
      const base = siteSlug(product.name).slice(0, 40) || "product";
      let slug = base;
      for (let n = 2; slugs.has(slug); n++) slug = `${base}-${n}`;
      slugs.add(slug);

      const photoPaths = new Map<string, string>();
      for (const file of product.photos)
        photoPaths.set(file, await upload(`${storeId}/${id}/media/${randomUUID()}.jpg`, await themePhoto(theme, file)));
      const gallery = product.photos.map((file, i) => ({ path: photoPaths.get(file)!, alt: i === 0 ? product.name : `${product.name}, photo ${i + 1}` }));
      const page = productPage(theme, product, gallery, storeId, id);
      const brand = parseBrand({ name: theme.storeName.slice(0, 40), look: undefined }, storeId, id);

      const inserted = await db.from("products").insert({
        id,
        store_id: storeId,
        storefront_id: created.id,
        slug,
        name: product.name,
        tagline: product.tagline,
        description: product.description,
        kind: "physical",
        status: "draft",
        currency: theme.currency,
        theme: "clean-minimal",
        brand,
        page,
        policies: {},
        shipping_profile_id: shippingProfileId,
      } as never);
      if (inserted.error) throw new HttpError(503, "The theme's products couldn't be created. Please try again.");
      productIds.push(id);
      byKey.set(product.key, id);

      const variants = product.variants ?? [{ options: {}, price: product.price ?? 0 }];
      const rows = variants.map((variant, position) => ({
        id: randomUUID(),
        store_id: storeId,
        product_id: id,
        position,
        options: variant.options,
        price_amount: variant.price,
        image_path: "photo" in variant && variant.photo ? (photoPaths.get(variant.photo) ?? null) : null,
        active: true,
      }));
      const saved = await db.from("product_variants").insert(rows as never);
      if (saved.error) throw new HttpError(503, "The theme's product options couldn't be created. Please try again.");
    }

    // The storefront: the theme's design, then its photos, collections and products.
    const designed = applyTemplate(
      { ...starterSite(theme.storeName, "catalog", theme.description), id: created.id, description: theme.description },
      template,
    );
    const collections = await Promise.all(
      theme.collections.map(async (collection) => ({
        id: randomUUID(),
        slug: siteSlug(collection.name),
        name: collection.name,
        description: collection.description,
        productIds: collection.products.map((key) => byKey.get(key)!).filter(Boolean),
        imagePath: await sitePhoto(collection.photo),
      })),
    );
    const sections = await Promise.all(
      designed.sections.map(async (section) => {
        if (section.type === "hero") return { ...section, title: theme.heroTitle, text: theme.description };
        if (section.type === "story")
          return { ...section, title: theme.story.title, text: theme.story.text, ...(theme.sectionImages.story ? { imagePath: await sitePhoto(theme.sectionImages.story) } : {}) };
        if (section.type === "banner" && theme.sectionImages.banner) return { ...section, imagePath: await sitePhoto(theme.sectionImages.banner) };
        if (section.type === "collections") return { ...section, enabled: true };
        return section;
      }),
    );
    const site: StoreSite = parseStoreSite({
      ...designed,
      heroImagePath: await sitePhoto(theme.heroImage),
      productIds,
      featuredIds: theme.featured.map((key) => byKey.get(key)!).filter(Boolean),
      collections,
      sections,
      // Shop and the collections first, then the starter pages the design added.
      navigation: [
        { label: "Shop all", target: "shop" },
        ...collections.slice(0, 4).map((c) => ({ label: c.name, target: `collection:${c.id}` })),
        ...designed.navigation.filter((n) => n.target.startsWith("page:")).slice(0, 5),
      ].slice(0, 10),
    });
    // Adding products moves the storefront's revision on, so save against its current one.
    const current = await db.from("storefronts").select("revision").eq("store_id", storeId).eq("id", created.id).single();
    if (current.error || !current.data) throw new HttpError(503, "The new storefront couldn't be read. Please try again.");
    await saveStoreSite(storeId, ownerId, { site, revision: current.data.revision, storefrontId: created.id });
    return { storefrontId: created.id, editorUrl: created.editorUrl, products: productIds.length };
  } catch (error) {
    // Leave nothing half-made: remove the products and the storefront this install created.
    if (productIds.length) await db.from("products").delete().eq("store_id", storeId).in("id", productIds);
    await db.from("storefronts").update({ deleted_at: new Date().toISOString() }).eq("store_id", storeId).eq("id", created.id);
    throw error;
  }
}
