import type { CompleteTheme, ThemeLink } from "./complete-themes";
import type { SiteSection } from "./store-site";

// Turns a complete theme's homepage into storefront blocks. The installer passes functions that copy
// each photo into the workspace and map names to the new collection and product ids; the preview passes
// ones that point at the theme's own files.

type Resolve = {
  photo: (file: string) => Promise<string> | string;
  collection: (name: string) => string | undefined;
  product: (key: string) => string | undefined;
};

export async function themeSections(theme: CompleteTheme, resolve: Resolve): Promise<SiteSection[]> {
  const link = (to: ThemeLink | undefined): string | null => {
    if (!to) return null;
    if (to === "shop") return "shop";
    const [kind, name] = [to.slice(0, to.indexOf(":")), to.slice(to.indexOf(":") + 1)];
    const id = kind === "collection" ? resolve.collection(name) : resolve.product(name);
    if (!id) throw new Error(`Theme ${theme.id} links to a missing ${kind}: ${name}`);
    return `${kind}:${id}`;
  };
  const fill = (value = "") => value.replaceAll("{name}", theme.storeName);
  const sections: SiteSection[] = [];
  for (const [i, block] of theme.homepage.entries()) {
    const items = block.items
      ? await Promise.all(
          block.items.map(async (item) => ({
            title: item.title,
            text: item.text,
            ...(item.photo ? { imagePath: await resolve.photo(item.photo) } : {}),
            ...(item.to ? { target: link(item.to) } : {}),
          })),
        )
      : undefined;
    const button = block.button ? { label: block.button.label, target: link(block.button.to)! } : undefined;
    const productId = block.product ? resolve.product(block.product) : undefined;
    if (block.product && !productId) throw new Error(`Theme ${theme.id} spotlights a missing product: ${block.product}`);
    sections.push({
      id: `${block.type}-${i + 1}`,
      type: block.type,
      enabled: true,
      title: fill(block.title),
      text: fill(block.text),
      ...(block.photo ? { imagePath: await resolve.photo(block.photo) } : {}),
      ...(block.layout ? { layout: block.layout } : {}),
      ...(block.tone ? { tone: block.tone } : {}),
      ...(block.spacing ? { spacing: block.spacing } : {}),
      ...(block.align ? { align: block.align } : {}),
      ...(button ? { button } : {}),
      ...(productId ? { productId } : {}),
      ...(items ? { items } : {}),
    });
  }
  return sections;
}
