import "server-only";
import { Resend } from "resend";
import { getSupabase } from "./supabase";
import { getDeployment, getEnv } from "./env";
import { emailAllowed } from "./deployment-rules";
import { HttpError } from "./http";
import { validEmail } from "./subscribers";
import { shopperApps } from "./workspace-apps";
import { publicProductUrl } from "./domains";
import { senderName } from "./physical-email";
import { emailButton } from "./email-button";
import { parseBrand } from "./store-themes";
import { soldOut } from "./stock";
import { variantLabel } from "./storefront";
import { getStore } from "./catalog";
import type { ProductVariant } from "./catalog.types";
import { ORDERS_EMAIL, SUPPORT_EMAIL } from "./platform-email";

// The Back-in-stock alerts app (lib/apps.ts). On a sold-out option (lib/stock.ts) a shopper can leave
// their email; when the owner adds stock and saves, each shopper waiting on that option gets one email
// with a link to it. The request is claimed (notified_at) before sending, so nobody is emailed twice,
// and nothing else is ever sent to that address.

export const STOCK_ALERT_CONSENT = "Email me once when this is back in stock.";
/** Waiting shoppers per option; beyond this the form still answers but nothing more is saved. */
const MAX_WAITING = 2000;
/** Emails sent per save; the rest go out on the next save. */
const MAX_SENT = 400;

type ProductRow = { id: string; store_id: string; storefront_id: string | null; slug: string; name: string; kind: string; status: string; brand: unknown };

async function physicalProduct(productId: string, storeId: string) {
  const { data, error } = await getSupabase().from("products").select("id,store_id,storefront_id,slug,name,kind,status,brand")
    .eq("id", productId).eq("store_id", storeId).eq("kind", "physical").is("deleted_at", null).maybeSingle();
  if (error) throw new Error("Could not load the product");
  return data as ProductRow | null;
}

/** A shopper asks to hear when a sold-out option is back. Answers the same whether or not they asked before. */
export async function requestStockAlert(body: Record<string, unknown>, storeId: string) {
  // A hidden field people never see; bots fill it in.
  if (typeof body.website === "string" && body.website.trim()) return { ok: true };
  if (!validEmail(body.email)) throw new HttpError(400, "Enter a valid email address.");
  const email = (body.email as string).trim().toLowerCase();
  if (typeof body.productId !== "string" || typeof body.variantId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.variantId))
    throw new HttpError(400, "Choose an option first.");
  const product = await physicalProduct(body.productId, storeId);
  if (!product || product.status !== "published" || !(await shopperApps(storeId)).includes("stock_alerts"))
    throw new HttpError(404, "Back-in-stock emails aren't available for this product.");
  const db = getSupabase();
  const { data: variant, error } = await db.from("product_variants").select("*")
    .eq("id", body.variantId.toLowerCase()).eq("product_id", product.id).eq("store_id", storeId).eq("active", true).maybeSingle();
  if (error) throw new Error("Could not load the option");
  if (!variant) throw new HttpError(404, "That option is no longer available.");
  if (!soldOut(variant as ProductVariant)) throw new HttpError(409, "Good news: this option is in stock now. Reload the page to buy it.");
  const { count } = await db.from("stock_alerts").select("id", { count: "exact", head: true })
    .eq("variant_id", variant.id).is("notified_at", null);
  if ((count ?? 0) >= MAX_WAITING) return { ok: true };
  const { error: saveError } = await db.from("stock_alerts").insert({ store_id: storeId, product_id: product.id, variant_id: variant.id, email });
  // Asked before: keep their place, and answer the same way.
  if (saveError && saveError.code !== "23505") throw new Error("Could not save the back-in-stock request");
  return { ok: true };
}

/** How many shoppers wait on each option of a product, for the store editor. */
export async function waitingForStock(productId: string, storeId: string): Promise<Record<string, number>> {
  const { data, error } = await getSupabase().from("stock_alerts").select("variant_id")
    .eq("store_id", storeId).eq("product_id", productId).is("notified_at", null);
  if (error) return {};
  const counts: Record<string, number> = {};
  for (const row of (data ?? []) as { variant_id: string }[]) counts[row.variant_id] = (counts[row.variant_id] ?? 0) + 1;
  return counts;
}

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function buildStockAlertEmail(input: { brand: string; product: string; option: string; link: string }) {
  const item = input.option ? `${input.product} (${input.option})` : input.product;
  return {
    subject: `${input.product} is back in stock`,
    html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#171717;max-width:560px">
<p>Good news: <strong>${escape(item)}</strong> is back in stock at ${escape(input.brand)}.</p>
${emailButton("Shop it now", input.link)}
<p style="font-size:12px;color:#737373">You asked for this one email when it was sold out. We won't email this address again about it.</p>
</div>`,
    text: `Good news: ${item} is back in stock at ${input.brand}.

Shop it now: ${input.link}

You asked for this one email when it was sold out. We won't email this address again about it.`,
  };
}

/**
 * After the owner saves a product: emails everyone waiting on an option that can be bought again, once.
 * Never throws, so a mail problem can't undo a save; unsent requests are released for the next save.
 */
export async function sendStockAlerts(productId: string, storeId: string) {
  try {
    if (!(await shopperApps(storeId)).includes("stock_alerts")) return 0;
    const db = getSupabase();
    const product = await physicalProduct(productId, storeId);
    if (!product || product.status !== "published") return 0;
    const { data: waiting } = await db.from("stock_alerts").select("*")
      .eq("store_id", storeId).eq("product_id", productId).is("notified_at", null).limit(MAX_SENT);
    if (!waiting?.length) return 0;
    const { data: variants } = await db.from("product_variants").select("*")
      .eq("store_id", storeId).eq("product_id", productId).eq("active", true);
    const back = new Map(((variants ?? []) as ProductVariant[]).filter((variant) => !soldOut(variant)).map((variant) => [variant.id, variant]));
    const due = (waiting as { id: string; variant_id: string; email: string }[]).filter((row) => back.has(row.variant_id));
    if (!due.length) return 0;
    // Claim first: a save at the same moment finds them taken.
    const { data: claimed } = await db.from("stock_alerts").update({ notified_at: new Date().toISOString() })
      .in("id", due.map((row) => row.id)).is("notified_at", null).select("id");
    const mine = new Set(((claimed ?? []) as { id: string }[]).map((row) => row.id));
    const send = due.filter((row) => mine.has(row.id));
    if (!send.length) return 0;

    let brand = product.name;
    try { brand = parseBrand(product.brand, storeId, product.id).name || brand; } catch { /* the product name stands in */ }
    if (product.storefront_id) {
      const { data: front } = await db.from("storefronts").select("site_published").eq("id", product.storefront_id).maybeSingle();
      brand = (front?.site_published as { name?: string } | null)?.name || brand;
    }
    const store = await getStore(storeId);
    const base = await publicProductUrl({ ...product, kind: "physical" });
    const deployment = getDeployment();
    const messages = send
      .filter((row) => deployment.production || emailAllowed(row.email, deployment.emailAllowlist))
      .map((row) => {
        const variant = back.get(row.variant_id)!;
        const link = `${base}${base.includes("?") ? "&" : "?"}variant=${variant.id}`;
        const message = buildStockAlertEmail({ brand, product: product.name, option: variantLabel(variant.options ?? {}), link });
        return {
          id: row.id,
          email: {
            from: `${senderName(brand)} <${ORDERS_EMAIL}>`, replyTo: store.support_email || SUPPORT_EMAIL, to: row.email,
            ...message,
            subject: deployment.production ? message.subject : `[${deployment.env === "preview" ? "Preview" : "Dev"}] ${message.subject}`,
          },
        };
      });
    const resend = new Resend(getEnv().RESEND_API_KEY);
    for (let start = 0; start < messages.length; start += 100) {
      const group = messages.slice(start, start + 100);
      const { error } = await resend.batch.send(group.map((message) => message.email));
      if (error) {
        // Release what wasn't sent, so the next save tries again.
        await db.from("stock_alerts").update({ notified_at: null }).in("id", messages.slice(start).map((message) => message.id));
        console.error("Back-in-stock emails could not be sent", { productId, unsent: messages.length - start });
        return start;
      }
    }
    return messages.length;
  } catch {
    console.error("Back-in-stock emails failed", { productId });
    return 0;
  }
}
