"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";

export function DeleteStoreButton({
  id,
  name,
  revision,
  storefront = false,
  storefrontId,
}: {
  id?: string;
  name: string;
  revision: number;
  storefront?: boolean;
  storefrontId?: string;
}) {
  const [open, setOpen] = useState(false),
    [confirmation, setConfirmation] = useState(""),
    [pending, setPending] = useState(false),
    [error, setError] = useState("");
  const router = useRouter(),
    label = storefront ? "Delete storefront" : "Delete";
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        className="store-delete-button"
        aria-label={`${label}: ${name}`}
        onClick={() => {
          setConfirmation("");
          setError("");
          setOpen(true);
        }}
      >
        <Trash2 size={15} />
        {label}
      </Button>
      <AlertDialog
        open={open}
        onOpenChange={(v) => {
          if (!pending) setOpen(v);
        }}
      >
        <AlertDialogContent className="store-delete-dialog">
          <AlertDialogHeader>
            <span className="store-delete-icon">
              <Trash2 size={22} />
            </span>
            <AlertDialogTitle>
              Delete {storefront ? "this storefront" : "this store"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {storefront
                ? "This takes the storefront and its product pages offline and stops its automated emails. Past orders and purchased downloads are kept. Products made for this storefront go with it, and a connected domain stays in Domains for you to reuse or remove."
                : "This removes the store from your products and takes its product page offline. Past orders and purchased downloads are kept."}{" "}
              This cannot be undone from the app.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <label className="store-delete-confirm">
            <span>
              Type <strong>{name}</strong> to confirm
            </span>
            <Input
              aria-label="Store name to confirm deletion"
              autoComplete="off"
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              disabled={pending}
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>
              Keep {storefront ? "storefront" : "store"}
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={pending || confirmation !== name}
              onClick={async () => {
                setPending(true);
                setError("");
                try {
                  const r = await fetch(
                    storefront ? "/api/admin/site" : "/api/admin/stores",
                    {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "delete",
                        id,
                        revision,
                        confirm_name: confirmation,
                        storefrontId,
                      }),
                    },
                  );
                  const result = await r.json();
                  if (!r.ok)
                    throw Error(result.error || "Could not delete this store.");
                  setOpen(false);
                  toast.success(storefront ? "Storefront deleted" : "Store deleted", { description: `${name} is offline. Past orders are kept.` });
                  if (storefront) router.push("/admin/site");
                  router.refresh();
                } catch (e) {
                  setError(
                    e instanceof Error
                      ? e.message
                      : "Could not delete this store.",
                  );
                } finally {
                  setPending(false);
                }
              }}
            >
              {pending
                ? "Deleting…"
                : `Delete ${storefront ? "storefront" : "store"}`}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
