"use client";
import { useEffect } from "react";

/**
 * Sends links to the merchant's own domains through PodStore (app/api/admin/open-store), which marks this device so
 * their visits to their own store aren't counted. Links keep their real address except while they're being followed.
 */
export function OwnStoreLinks({ hosts }: { hosts: string[] }) {
  const known = hosts.join(" ");
  useEffect(() => {
    if (!known) return;
    const own = new Set(known.split(" "));
    const follow = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || event.button > 1 || link.hasAttribute("download") || link.protocol !== "https:" || !own.has(link.hostname)) return;
      const address = link.getAttribute("href")!;
      const through = `/api/admin/open-store?to=${encodeURIComponent(link.href)}`;
      link.setAttribute("href", through);
      setTimeout(() => { if (link.getAttribute("href") === through) link.setAttribute("href", address); });
    };
    document.addEventListener("click", follow, true);
    document.addEventListener("auxclick", follow, true);
    return () => { document.removeEventListener("click", follow, true); document.removeEventListener("auxclick", follow, true); };
  }, [known]);
  return null;
}
