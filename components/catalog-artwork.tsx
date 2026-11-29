"use client";

import { useState } from "react";
import Image from "next/image";
import { BookOpen, Store } from "lucide-react";

/** Decorative catalog imagery. A failed or missing upload never hides the product's controls. */
export function CatalogArtwork({ src, physical }: { src: string | null; physical: boolean }) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  return <div className="catalog-artwork">
    {src && src !== failedSource
      // Unoptimized keeps authenticated draft-cover requests in the owner's browser.
      ? <Image src={src} alt="" fill unoptimized sizes="(max-width: 600px) 100vw, 360px" onError={() => setFailedSource(src)} />
      : <div className="catalog-artwork-fallback" aria-hidden="true">{physical ? <Store /> : <BookOpen />}<span>{physical ? "Product store" : "Digital download"}</span></div>}
  </div>;
}
