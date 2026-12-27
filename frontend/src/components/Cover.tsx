"use client";

import { Music2 } from "lucide-react";
import { useState } from "react";
import { useOfflineArtworkUrl } from "@/hooks/useOfflineArtwork";

interface CoverProps {
  src?: string;
  alt?: string;
  /** With this and `offline`, uses the cover saved with the download. */
  trackId?: string;
  offline?: boolean;
  className?: string;
}

/** Cover art that fills its box, with a plain note when there is none or it fails to load. */
export function Cover({ src = "", alt = "", trackId = "", offline = false, className = "" }: CoverProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const saved = useOfflineArtworkUrl(trackId, src, Boolean(trackId) && offline);
  const url = saved || src;
  if (!url || failedSrc === url) {
    return (
      <span className={`flex h-full w-full items-center justify-center bg-zinc-200 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400 ${className}`}>
        <Music2 className="h-2/5 max-h-10 w-2/5 max-w-10" />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailedSrc(url)}
      className={`h-full w-full object-cover ${className}`}
    />
  );
}

/** Four covers in a square, or one if there aren't four different ones. */
export function CoverMosaic({ images }: { images: string[] }) {
  const covers = [...new Set(images.filter(Boolean))];
  if (covers.length < 4) return <Cover src={covers[0]} />;
  return (
    <span className="grid h-full w-full grid-cols-2 grid-rows-2">
      {covers.slice(0, 4).map((src) => (
        <span key={src} className="min-h-0 overflow-hidden">
          <Cover src={src} />
        </span>
      ))}
    </span>
  );
}
