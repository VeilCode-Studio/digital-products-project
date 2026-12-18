"use client";

import { useState } from "react";
import Image from "next/image";
import { Maximize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Monogram } from "@/components/site/monogram";

export type DigitalProductImage = { src: string; alt: string; unoptimized?: boolean };

export function DigitalProductGallery({ images }: { images: DigitalProductImage[] }) {
  const [selected, setSelected] = useState(0);
  const image = images[selected] ?? images[0];
  if (!image) return <div className="vc-pd-stage"><Monogram className="vc-product-mark" /></div>;

  return <div>
    <Dialog>
      <div className="vc-pd-stage">
        <Image src={image.src} alt={image.alt} fill sizes="(max-width: 900px) 94vw, 55vw" unoptimized={image.unoptimized} loading="eager" fetchPriority={selected === 0 ? "high" : undefined} />
        <DialogTrigger render={<Button type="button" size="icon" variant="outline" className="vc-pd-zoom" aria-label={`Enlarge ${image.alt}`} />}>
          <Maximize2 size={18} aria-hidden="true" />
        </DialogTrigger>
      </div>
      <DialogContent className="z-[80] max-w-[min(94vw,76rem)]" overlayClassName="z-[79] bg-black/55">
        <DialogTitle className="sr-only">{image.alt}</DialogTitle>
        <div className="relative h-[min(76dvh,55rem)]">
          <Image src={image.src} alt={image.alt} fill sizes="94vw" unoptimized={image.unoptimized} className="object-contain" />
        </div>
      </DialogContent>
    </Dialog>
    {images.length > 1 && <div className="vc-pd-thumbnails" role="group" aria-label="Product images">
      <span className="sr-only" aria-live="polite">Image {selected + 1} of {images.length}</span>
      {images.map((item, index) => (
        <Button key={item.src} type="button" variant="outline" className="vc-pd-thumb" aria-label={`Show ${item.alt}`} aria-pressed={index === selected} onClick={() => setSelected(index)}>
          <Image src={item.src} alt="" fill sizes="90px" unoptimized={item.unoptimized} />
        </Button>
      ))}
    </div>}
  </div>;
}
