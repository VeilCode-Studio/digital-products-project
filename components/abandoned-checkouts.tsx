"use client";
import { Copy, Mail } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import type { Recovery } from "./orders-table";

export function RecoveryActions({
  entry,
  storeName,
  expires,
}: {
  entry: Recovery;
  storeName: string;
  expires: number;
}) {
  const url = entry.recoveryUrl;
  if (!url) return <>—</>;
  const subject = "Your " + entry.product + " is still waiting";
  const body =
    "Hi,\n\nYou left " +
    entry.product +
    " in your cart at " +
    storeName +
    ". You can return to your checkout here.\n\n" +
    url +
    "\n\nThanks,\n" +
    storeName;
  const valid = () => {
    if (Date.now() < expires) return true;
    toast.error("This recovery link has expired.");
    return false;
  };
  return (
    <div className="oh-actions">
      {entry.email && (
        <a
          href={
            "mailto:" +
            encodeURIComponent(entry.email) +
            "?subject=" +
            encodeURIComponent(subject) +
            "&body=" +
            encodeURIComponent(body)
          }
          onClick={(e) => {
            if (!valid()) e.preventDefault();
          }}
        >
          <Mail size={16} />
          Email
        </a>
      )}
      <Button
        variant="outline"
        aria-label={"Copy link for " + entry.product}
        onClick={async () => {
          if (!valid()) return;
          try {
            await navigator.clipboard.writeText(url);
            toast.success("Recovery link copied");
          } catch {
            toast.error("Allow clipboard access to copy this link.");
          }
        }}
      >
        <Copy size={16} />
        {!entry.email && "Copy link"}
      </Button>
    </div>
  );
}
