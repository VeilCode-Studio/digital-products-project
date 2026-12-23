import type { ReactNode } from "react";
import { storeFontVariables } from "@/app/s/[slug]/fonts";
import { siteVariables } from "@/lib/store-site";
import type { ShopIdentity } from "@/lib/shop-identity";
import { inkOn } from "@/lib/site-icons";
import "./shop-mail-page.css";

/**
 * The page an email link opens (confirm a subscription, unsubscribe), dressed as the shop the person signed
 * up on. Never PodStore's header: a shopper has only ever heard of the shop.
 */
export function ShopMailPage({ shop, children }: { shop: ShopIdentity | null; children: ReactNode }) {
  // eslint-disable-next-line @next/next/no-img-element -- a small logo that may sit on any shop's domain
  const brand = shop && (shop.logo ? <img src={shop.logo} alt={shop.name} /> : <span>{shop.name}</span>);
  return (
    <div className={`shop-mail ${storeFontVariables}`} style={shop ? ((shop.look ? siteVariables(shop.look) : { "--site-accent": shop.accent, "--site-on-accent": inkOn(shop.accent) }) as React.CSSProperties) : undefined}>
      {shop && <header>{shop.url ? <a href={shop.url}>{brand}</a> : brand}</header>}
      <main>{children}</main>
      {shop && <footer><p>{shop.name}</p>{shop.url && <a href={shop.url}>Back to the shop</a>}</footer>}
    </div>
  );
}
