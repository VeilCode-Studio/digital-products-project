import type { CSSProperties } from "react";
let urls: Record<string, string> = {};
export function setPreviewImages(next: Record<string, string>) {
  urls = next;
}
/** All image access is supplied by the authenticated preview tool. No owner cookie is used. */
export default function PreviewImage({
  src,
  alt,
  width,
  height,
  className,
  style,
  sizes,
}: {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
  style?: CSSProperties;
  sizes?: string;
  unoptimized?: boolean;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- MCP iframe uses supplied signed URLs, not Next image optimization.
    <img
      src={urls[src] ?? src}
      alt={alt}
      width={width}
      height={height}
      className={className}
      style={style}
      sizes={sizes}
    />
  );
}
