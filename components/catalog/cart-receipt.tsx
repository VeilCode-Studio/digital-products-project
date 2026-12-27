"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, LoaderCircle } from "lucide-react";
import { legalPath } from "@/lib/storefront-paths";
import { useStoreCart } from "./store-cart";
export function CartReceipt({
  storeId,
  storefrontId,
  reference,
  paid,
  hasPhysical,
}: {
  storeId: string;
  storefrontId?: string;
  reference: string;
  paid: boolean;
  hasPhysical: boolean;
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
  return (
    <main className="catalog-page-copy catalog-order">
      <span className="catalog-eyebrow">Your order</span>
      {complete ? <Check size={32} /> : <LoaderCircle size={32} />}
      <h1>
        {complete
          ? "Thank you. It’s yours."
          : waiting
            ? "Confirming your payment."
            : "Your confirmation is taking a little longer."}
      </h1>
      <p>
        {complete
          ? `Your receipt and any download links will arrive by email.${hasPhysical ? " We’ll send tracking details when your physical items ship." : ""}`
          : "We’ll confirm by email once your payment is recorded. If you were charged, please don’t pay again. Contact the store if you need help."}
      </p>
      <Link
        className="catalog-cta"
        href={`${storefrontId ? `/sites/${storefrontId}` : `/shops/${storeId}`}/shop`}
      >
        Keep exploring
      </Link>
      <p>
        <Link
          href={storefrontId ? `/sites/${storefrontId}/support` : legalPath("support", storeId)}
        >
          Contact the store
        </Link>
      </p>
    </main>
  );
}
