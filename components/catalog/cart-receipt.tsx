"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Check, FileDown, LoaderCircle, Package } from "lucide-react";
import { legalPath } from "@/lib/storefront-paths";
import type { ReceiptView } from "@/lib/receipt-view";
import { useStoreCart } from "./store-cart";
export function CartReceipt({
  storeId,
  storefrontId,
  reference,
  paid,
  view,
}: {
  storeId: string;
  storefrontId?: string;
  reference: string;
  paid: boolean;
  view: ReceiptView;
}) {
  const [complete, setComplete] = useState(paid),
    [waiting, setWaiting] = useState(true);
  const clear = useStoreCart()?.clear;
  useEffect(() => {
    if (complete) {
      try {
        localStorage.removeItem(
          `veilcode-cart-v1-${storeId}${storefrontId ? "-" + storefrontId : ""}`,
        );
      } catch {}
      clear?.();
      return;
    }
    let active = true,
      count = 0;
    const timer = setInterval(async () => {
      if (++count > 20) {
        clearInterval(timer);
        setWaiting(false);
        return;
      }
      try {
        const r = await fetch(
          `/api/cart/status?storeId=${storeId}&ref=${reference}`,
        );
        const data = await r.json();
        if (active && r.ok && data.status === "paid") {
          setComplete(true);
          clearInterval(timer);
        }
      } catch {}
    }, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [complete, storeId, storefrontId, reference, clear]);
  const site = storefrontId ? `/sites/${storefrontId}` : `/shops/${storeId}`;
  return (
    <main className="catalog-page-copy catalog-order">
      {complete ? (
        <Check size={32} aria-hidden="true" />
      ) : (
        <LoaderCircle size={32} aria-hidden="true" className={waiting ? "is-waiting" : undefined} />
      )}
      <span className="catalog-eyebrow">Your order</span>
      <div role="status">
        <h1>
          {complete
            ? view.title
            : waiting
              ? "Confirming your payment."
              : "Your confirmation is taking a little longer."}
        </h1>
        <p>
          {complete
            ? view.text
            : "We’ll confirm by email once your payment is recorded. If you were charged, please don’t pay again. Contact the store if you need help."}
        </p>
      </div>
      <ul className="catalog-order-items" aria-label="What you bought">
        {view.items.map((item) => (
          <li key={item.key}>
            <span className="catalog-order-photo">
              {item.image ? (
                <Image src={item.image} alt="" fill sizes="72px" />
              ) : item.digital ? (
                <FileDown size={24} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Package size={24} strokeWidth={1.5} aria-hidden="true" />
              )}
            </span>
            <span>
              <strong>{item.name}</strong>
              {item.detail && <small>{item.detail}</small>}
            </span>
            {item.how && <small>{item.how}</small>}
          </li>
        ))}
      </ul>
      <Link className="catalog-cta" href={`${site}/shop`}>
        Keep exploring
      </Link>
      <p className="catalog-order-help">
        {complete ? `${view.help} ` : ""}
        <Link href={storefrontId ? `${site}/support` : legalPath("support", storeId)}>
          {complete ? "contact the store" : "Contact the store"}
        </Link>
        {complete ? "." : ""}
      </p>
    </main>
  );
}
