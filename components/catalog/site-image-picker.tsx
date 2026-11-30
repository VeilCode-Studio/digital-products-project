"use client";
import { useState } from "react";
import Image from "next/image";
import { ImagePlus, LoaderCircle, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { siteMediaSrc } from "@/lib/store-site";
export function SiteImagePicker({
  label,
  value,
  onChange,
  onPendingChange,
}: {
  label: string;
  value: string | null;
  onChange: (path: string | null) => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const [pending, setPending] = useState(false),
    [error, setError] = useState("");
  return (
    <div className="builder-image-picker">
      <span>{label}</span>
      <div>
        {value ? (
          <Image
            src={siteMediaSrc(value)}
            alt={label}
            width={280}
            height={150}
            unoptimized
          />
        ) : (
          <ImagePlus size={28} strokeWidth={1.3} />
        )}
        <label>
          {pending ? (
            <>
              <LoaderCircle size={15} />
              Uploading…
            </>
          ) : value ? (
            "Replace image"
          ) : (
            "Upload your own image"
          )}
          <Input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/avif"
            disabled={pending}
            aria-label={`Upload ${label.toLowerCase()}`}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              e.target.value = "";
              setPending(true);
              onPendingChange?.(true);
              setError("");
              try {
                if (file.size > 4 * 1024 * 1024)
                  throw Error("Choose an image smaller than 4 MB.");
                const form = new FormData();
                form.set("image", file);
                const response = await fetch("/api/admin/site/media", {
                  method: "POST",
                  body: form,
                });
                const data = await response.json();
                if (!response.ok) throw Error(data.error || "Upload failed.");
                onChange(data.path);
              } catch (cause) {
                setError(
                  cause instanceof Error ? cause.message : "Please try again.",
                );
              } finally {
                setPending(false);
                onPendingChange?.(false);
              }
            }}
          />
        </label>
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove ${label.toLowerCase()}`}
            disabled={pending}
            onClick={() => onChange(null)}
          >
            <X size={15} />
          </Button>
        )}
      </div>
      <small>JPG, PNG, WebP or AVIF. Up to 4 MB.</small>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
