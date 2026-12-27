"use client";

import { useEffect, useState } from "react";
import { SongListPage } from "@/components/SongListPage";
import type { DiscoverCollectionDetail, Track } from "@/lib/types";

interface CollectionViewProps {
  type: "album" | "playlist";
  id: string;
  onBack: () => void;
  onPlayAll: (tracks: Track[], index: number, shuffle?: boolean) => void;
  onDownloadBatch: (tracks: Track[]) => void;
}

/** An album, or a playlist from the charts. */
export function CollectionView({ type, id, onBack, onPlayAll, onDownloadBatch }: CollectionViewProps) {
  const [collection, setCollection] = useState<DiscoverCollectionDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/home/${type}?id=${encodeURIComponent(id)}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data: DiscoverCollectionDetail) => {
        if (!cancelled) setCollection(data);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [type, id, attempt]);

  return (
    <SongListPage
      title={collection?.title ?? ""}
      subtitle={[collection?.subtitle, collection?.year].filter(Boolean).join(" · ")}
      image={collection?.image}
      tracks={collection?.tracks ?? []}
      loading={!collection && !failed}
      error={failed ? `This ${type} couldn't be loaded` : null}
      onRetry={() => {
        setFailed(false);
        setAttempt((n) => n + 1);
      }}
      emptyTitle="No playable songs"
      emptyText={`None of the songs in this ${type} are available.`}
      onBack={onBack}
      onPlay={onPlayAll}
      onDownloadAll={onDownloadBatch}
    />
  );
}
