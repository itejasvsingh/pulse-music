"use client";

import { useEffect, useState } from "react";
import { CoverRow } from "@/components/CoverRow";
import { SectionTitle } from "@/components/ScreenHeader";
import { SongListPage } from "@/components/SongListPage";
import type { DiscoverAlbum, DiscoverPlaylist, Track } from "@/lib/types";

interface MoodViewProps {
  id: string;
  params?: string;
  title: string;
  onBack: () => void;
  onSelectAlbum: (id: string) => void;
  onSelectPlaylist: (id: string) => void;
  onPlayAll: (tracks: Track[], index: number, shuffle?: boolean) => void;
  onDownloadBatch: (tracks: Track[]) => void;
}

interface MoodDetail {
  tracks?: Track[];
  albums?: DiscoverAlbum[];
  playlists?: DiscoverPlaylist[];
}

export function MoodView({
  id,
  params,
  title,
  onBack,
  onSelectAlbum,
  onSelectPlaylist,
  onPlayAll,
  onDownloadBatch,
}: MoodViewProps) {
  const [detail, setDetail] = useState<MoodDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const query = new URLSearchParams(params ? { id, params } : { id });
    fetch(`/api/home/genre?${query}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data: MoodDetail) => {
        if (!cancelled) setDetail(data);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [id, params, attempt]);

  const rows = [
    { title: "Playlists", items: detail?.playlists ?? [], open: onSelectPlaylist },
    { title: "Albums", items: detail?.albums ?? [], open: onSelectAlbum },
  ].filter((row) => row.items.length > 0);

  return (
    <SongListPage
      title={title}
      tracks={detail?.tracks ?? []}
      loading={!detail && !failed}
      error={failed ? `${title} couldn't be loaded` : null}
      onRetry={() => {
        setFailed(false);
        setAttempt((n) => n + 1);
      }}
      emptyTitle={rows.length > 0 ? "" : "Nothing here right now"}
      onBack={onBack}
      onPlay={onPlayAll}
      onDownloadAll={onDownloadBatch}
    >
      {rows.map((row) => (
        <section key={row.title} className="mt-7">
          <SectionTitle title={row.title} />
          <CoverRow
            items={row.items.map((item) => ({
              key: item.id,
              title: item.title,
              subtitle: item.subtitle,
              image: item.image,
              onSelect: () => row.open(item.id),
            }))}
          />
        </section>
      ))}
    </SongListPage>
  );
}
