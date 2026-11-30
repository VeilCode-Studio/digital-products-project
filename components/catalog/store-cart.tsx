"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import Image from "next/image";
import { ShoppingBag, Minus, Plus, X, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import type { SiteProduct } from "@/lib/store-site";
import { discountedUnit, offerFor } from "@/lib/store-page";
import type { CartSelection } from "@/lib/cart-types";

type Cart = {
  items: CartSelection[];
  add: (product: SiteProduct, variantId?: string) => void;
  open: () => void;
  clear: () => void;
  addById: (id: string, variantId?: string, quantity?: number) => void;
};
const Context = createContext<Cart | null>(null);
export const useStoreCart = () => useContext(Context);
const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency }).format(
    amount / 100,
  );
export function StoreCartProvider({
  storeId,
  storefrontId,
  products,
  children,
}: {
  storeId: string;
  storefrontId?: string;
  products: SiteProduct[];
  children: React.ReactNode;
}) {
  const reservation = useRef<{ key: string; id: string } | null>(null);
  const key = `veilcode-cart-v1-${storeId}${storefrontId ? "-" + storefrontId : ""}`;
  const [items, setItems] = useState<CartSelection[]>([]),
    [ready, setReady] = useState(false),
    [opened, setOpened] = useState(false),
    [pending, setPending] = useState(false),
    [error, setError] = useState("");
  const clear = useCallback(() => {
    try {
      localStorage.removeItem(key);
    } catch {}
    setItems([]);
  }, [key]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(key) ?? "[]");
        if (Array.isArray(saved))
          setItems(
            saved
              .filter(
                (x) =>
                  x &&
                  typeof x.productId === "string" &&
                  (x.variantId === null || typeof x.variantId === "string") &&
                  Number.isInteger(x.quantity) &&
                  x.quantity >= 1 &&
                  x.quantity <= 10,
              )
              .slice(0, 20),
          );
      } catch {}
      setReady(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [key]);
  useEffect(() => {
    if (ready)
      try {
        localStorage.setItem(key, JSON.stringify(items));
      } catch {}
  }, [key, items, ready]);
  function add(product: SiteProduct, variantId?: string, quantity = 1) {
    const variant = variantId ?? product.variants[0]?.id ?? null;
    if (product.kind === "physical" && !variant) return;
    setItems((previous) => {
      const found = previous.find(
        (i) => i.productId === product.id && i.variantId === variant,
      );
      return found
        ? previous.map((i) =>
            i === found
              ? {
                  ...i,
                  quantity:
                    product.kind === "digital"
                      ? 1
                      : Math.min(10, i.quantity + quantity),
                }
              : i,
          )
        : previous.length >= 20
          ? previous
          : [
              ...previous,
              {
                productId: product.id,
                variantId: product.kind === "digital" ? null : variant,
                quantity: product.kind === "digital" ? 1 : quantity,
              },
            ];
    });
    setError("");
    setOpened(true);
  }
  const resolved = items.map((item, index) => {
    const product = products.find((p) => p.id === item.productId && !p.draft);
    const variant = product?.variants.find((v) => v.id === item.variantId);
    return {
      item,
      index,
      product,
      variant,
      price:
        product?.kind === "physical"
          ? variant
            ? discountedUnit(
                variant.price,
                offerFor(product.offers ?? [], item.quantity),
              )
            : null
          : product?.price,
    };
  });
  const currencies = [
    ...new Set(
      resolved.filter((r) => r.product).map((r) => r.product!.currency),
    ),
  ];
  const total = resolved.reduce(
    (sum, r) => sum + (r.price ?? 0) * r.item.quantity,
    0,
  );
  async function checkout() {
    setPending(true);
    setError("");
    const signature = JSON.stringify(items);
    if (reservation.current?.key !== signature)
      reservation.current = { key: signature, id: crypto.randomUUID() };
    try {
      const response = await fetch("/api/cart/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId,
          storefrontId,
          checkoutId: reservation.current.id,
          items,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) reservation.current = null;
        throw new Error(result.error || "Checkout could not be opened.");
      }
      window.location.assign(result.url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Please try again.");
      setPending(false);
    }
  }
  return (
    <Context.Provider
      value={{
        items,
        add,
        clear,
        addById: (id, variantId, quantity) => {
          const product = products.find((p) => p.id === id);
          if (product) add(product, variantId, quantity);
        },
        open: () => {
          setError("");
          setOpened(true);
        },
      }}
    >
      {children}
      <Dialog open={opened} onOpenChange={setOpened}>
        <DialogContent className="catalog-cart-dialog">
          <DialogTitle>Your bag</DialogTitle>
          <DialogDescription>
            Review your selection. Prices, availability, shipping and discounts
            are confirmed at checkout.
          </DialogDescription>
          {!items.length ? (
            <div className="catalog-empty">
              <ShoppingBag size={40} />
              <p>Your next favorite is waiting.</p>
              <Button onClick={() => setOpened(false)}>
                Continue exploring
              </Button>
            </div>
          ) : (
            <>
              <div className="catalog-cart-lines">
                {resolved.map(({ item, index, product, variant, price }) => (
                  <article key={`${item.productId}-${item.variantId}`}>
                    <div className="catalog-cart-thumb">
                      {variant?.image || product?.image ? (
                        <Image
                          src={variant?.image || product!.image!}
                          alt=""
                          width={70}
                          height={84}
                        />
                      ) : (
                        <ShoppingBag size={24} />
                      )}
                    </div>
                    <div>
                      <strong>{product?.name ?? "No longer available"}</strong>
                      {variant && <small>{variant.label}</small>}
                      <small>
                        {price != null && product
                          ? money(price, product.currency)
                          : "Remove this item to continue."}
                      </small>
                      {product?.kind === "physical" && (
                        <div className="catalog-quantity">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Reduce ${product.name} quantity`}
                            disabled={pending || item.quantity <= 1}
                            onClick={() =>
                              setItems(
                                items.map((x, i) =>
                                  i === index
                                    ? { ...x, quantity: x.quantity - 1 }
                                    : x,
                                ),
                              )
                            }
                          >
                            <Minus size={13} />
                          </Button>
                          <span>{item.quantity}</span>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Increase ${product.name} quantity`}
                            disabled={pending || item.quantity >= 10}
                            onClick={() =>
                              setItems(
                                items.map((x, i) =>
                                  i === index
                                    ? { ...x, quantity: x.quantity + 1 }
                                    : x,
                                ),
                              )
                            }
                          >
                            <Plus size={13} />
                          </Button>
                        </div>
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${product?.name ?? "unavailable item"}`}
                      disabled={pending}
                      onClick={() =>
                        setItems(items.filter((_, i) => i !== index))
                      }
                    >
                      <X size={17} />
                    </Button>
                  </article>
                ))}
              </div>
              {currencies.length > 1 && (
                <p role="alert">
                  Choose items in the same currency for one checkout.
                </p>
              )}
              {error && (
                <p role="alert" className="form-error">
                  {error}
                </p>
              )}
              <div className="catalog-cart-total">
                <span>Subtotal</span>
                <strong>
                  {currencies.length === 1
                    ? money(total, currencies[0])
                    : "Multiple currencies"}
                </strong>
              </div>
              <Button
                className="catalog-checkout"
                disabled={
                  pending ||
                  currencies.length !== 1 ||
                  resolved.some((r) => r.price == null)
                }
                onClick={checkout}
              >
                {pending ? "Opening secure checkout…" : "Continue to checkout"}
                <ArrowRight size={17} />
              </Button>
              <small>Secure payment through this store’s Stripe account.</small>
            </>
          )}
        </DialogContent>
      </Dialog>
    </Context.Provider>
  );
}
export function SiteCartButton() {
  const cart = useStoreCart();
  return (
    <Button
      variant="ghost"
      className="catalog-bag"
      onClick={() => cart?.open()}
      aria-label={`Open bag, ${cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0} items`}
    >
      <ShoppingBag size={19} />
      <span>Bag ({cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0})</span>
    </Button>
  );
}
