"use client";
import { useState } from "react";
import { Film, LoaderCircle, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { siteMediaSrc } from "@/lib/store-site";
import { mediaUploadProblem } from "@/lib/store-media";

// Picks a silent looping video for a homepage block. Videos go straight from the browser to storage
// (they're too big for a normal upload), then the server checks what arrived (app/api/admin/site/video).

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch("/api/admin/site/video", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.error || "The upload failed. Please try again.");
  return data as T;
}

function put(url: string, file: File, contentType: string, onProgress: (share: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", contentType);
    request.setRequestHeader("x-upsert", "false");
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    request.onload = () => (request.status >= 200 && request.status < 300 ? resolve() : reject(new Error("The upload failed. Please try again.")));
    request.onerror = () => reject(new Error("The upload stopped. Check your connection and try again."));
    request.send(file);
  });
}

export function SiteVideoPicker({
  label,
  hint,
  value,
  onChange,
  onPendingChange,
}: {
  label: string;
  hint: string;
  value: string | null;
  onChange: (path: string | null) => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const [progress, setProgress] = useState<number | null>(null),
    [error, setError] = useState("");
  const pending = progress !== null;
  return (
    <div className="builder-image-picker builder-video-picker">
      <span>{label}</span>
      <div>
        {value ? (
          <video src={siteMediaSrc(value)} muted loop playsInline autoPlay aria-label={label} />
        ) : (
          <Film size={28} strokeWidth={1.3} />
        )}
        <label>
          {pending ? (
            <>
              <LoaderCircle size={15} />
              Uploading {Math.round((progress ?? 0) * 100)}%
            </>
          ) : value ? (
            "Replace video"
          ) : (
            "Upload a video"
          )}
          <Input
            type="file"
            accept="video/mp4,video/webm"
            disabled={pending}
            aria-label={`Upload ${label.toLowerCase()}`}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              e.target.value = "";
              setError("");
              const problem = mediaUploadProblem(file.name, file.size);
              if (problem || !/\.(mp4|webm)$/i.test(file.name)) {
                setError(problem ?? "Choose an MP4 or WebM video.");
                return;
              }
              setProgress(0);
              onPendingChange?.(true);
              try {
                const prepared = await call<{ signedUrl: string; path: string; contentType: string }>({
                  action: "prepare",
                  filename: file.name,
                  size: file.size,
                });
                await put(prepared.signedUrl, file, prepared.contentType, setProgress);
                const confirmed = await call<{ path: string }>({ action: "confirm", path: prepared.path });
                onChange(confirmed.path);
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : "Please try again.");
              } finally {
                setProgress(null);
                onPendingChange?.(false);
              }
            }}
          />
        </label>
        {value && (
          <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${label.toLowerCase()}`} disabled={pending} onClick={() => onChange(null)}>
            <X size={15} />
          </Button>
        )}
      </div>
      <small>{hint}</small>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
