"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, ArrowUpRight, Eye, Store, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { StoreModeChoice } from "./store-mode-choice";
import type { StoreMode } from "@/lib/store-site";
/** Opens the new-storefront form. With a template, the studio then opens on that design. */
export function CreateStorefrontButton({
  template,
  label = "New storefront",
  variant = "primary",
  quick = false,
}: {
  template?: { id: string; name: string };
  label?: string;
  variant?: "primary" | "secondary";
  quick?: boolean;
} = {}) {
  const [open, setOpen] = useState(false),
    [mode, setMode] = useState<StoreMode | null>(null),
    [name, setName] = useState(""),
    [brief, setBrief] = useState(""),
    [pending, setPending] = useState(false),
    [error, setError] = useState("");
  const router = useRouter();
  return (
    <>
      {quick ? <Button variant="ghost" onClick={()=>setOpen(true)}><Store/>{label}<ArrowRight/></Button> : <Button className={`button ${variant}`} onClick={() => setOpen(true)}>
        <Plus size={17} />
        {label}
      </Button>}
      <Dialog open={open} onOpenChange={(v) => !pending && setOpen(v)}>
        <DialogContent className="storefront-create-dialog">
          <DialogTitle>A home for your next brand.</DialogTitle>
          <DialogDescription>
            Each storefront has its own products, categories, design and web
            address.{template ? ` It starts with the ${template.name} design.` : ""}
          </DialogDescription>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setPending(true);
              setError("");
              try {
                const r = await fetch("/api/admin/site", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ action: "create", name, mode, brief }),
                });
                const result = await r.json();
                if (!r.ok)
                  throw Error(
                    result.error || "Could not create your storefront.",
                  );
                router.push(
                  `/admin/site/${result.id}${template ? `?template=${encodeURIComponent(template.id)}` : ""}`,
                );
                router.refresh();
                setOpen(false);
              } catch (e) {
                setError(e instanceof Error ? e.message : "Please try again.");
              } finally {
                setPending(false);
              }
            }}
          >
            <StoreModeChoice
              value={mode}
              onChange={setMode}
              disabled={pending}
            />
            <label>
              Storefront name
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                required
                placeholder="Your brand name"
                disabled={pending}
              />
            </label>
            <label>
              What will you sell?
              <Textarea
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                maxLength={500}
                placeholder="A little about your products, your customers and the feel you want."
                disabled={pending}
              />
            </label>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <Button
              type="submit"
              className="button primary"
              disabled={!mode || !name.trim() || pending}
            >
              {pending ? "Creating…" : "Create my storefront"}
              <ArrowUpRight size={16} />
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
export function PreviewStorefrontButton({
  storefrontId,
  disabled = false,
  className,
}: {
  storefrontId: string;
  disabled?: boolean;
  className?: string;
}) {
  const [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [url, setUrl] = useState("");
  return (
    <div className="storefront-preview-action">
      <Button
        variant="outline"
        className={className}
        disabled={disabled || pending}
        onClick={async () => {
          setPending(true);
          setError("");
          const tab = window.open("about:blank", "_blank");
          if (tab) tab.opener = null;
          try {
            const r = await fetch("/api/admin/site", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "preview", storefrontId }),
            });
            const data = await r.json();
            if (!r.ok) throw Error(data.error || "Could not open preview.");
            setUrl(data.url);
            if (tab) tab.location.replace(data.url);
          } catch (e) {
            tab?.close();
            setError(
              e instanceof Error ? e.message : "Could not open preview.",
            );
          } finally {
            setPending(false);
          }
        }}
      >
        <Eye size={16} />
        {pending ? "Preparing preview…" : "Preview storefront"}
      </Button>
      {url && (
        <a href={url} target="_blank" rel="noreferrer">
          Open shareable preview ↗
        </a>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </div>
  );
}
