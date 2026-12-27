"use client";

import dynamic from "next/dynamic";
import { TrackListSkeleton } from "@/components/Skeletons";
import { SongListPage } from "@/components/SongListPage";
import { useSwipeBack } from "@/hooks/useSwipeBack";
import type { Track } from "@/lib/types";

const loading = () => <TrackListSkeleton count={6} />;
/** Shared with useSaveForOffline, so these pages open without a connection too. */
export const detailScreens = {
  ArtistView: () => import("@/components/ArtistView").then((m) => m.ArtistView),
  CollectionView: () => import("@/components/CollectionView").then((m) => m.CollectionView),
  MoodView: () => import("@/components/MoodView").then((m) => m.MoodView),
};
const ArtistView = dynamic(detailScreens.ArtistView, { ssr: false, loading });
const CollectionView = dynamic(detailScreens.CollectionView, { ssr: false, loading });
const MoodView = dynamic(detailScreens.MoodView, { ssr: false, loading });

/** A page opened from Home, Search or Library. */
export type DetailTarget =
  | { type: "artist" | "album" | "playlist"; id: string }
  | { type: "mood"; id: string; params?: string; title: string }
  | { type: "songs"; id: string; title: string; subtitle?: string; tracks: Track[]; numbered?: boolean };

interface DetailViewProps {
  target: DetailTarget;
  onOpen: (target: DetailTarget) => void;
  onBack: () => void;
  onPlayAll: (tracks: Track[], index: number, shuffle?: boolean) => void;
  onDownloadBatch: (tracks: Track[]) => void;
}

export function DetailView({ target, onOpen, onBack, onPlayAll, onDownloadBatch }: DetailViewProps) {
  const swipeBackHandlers = useSwipeBack(onBack, true);
  const shared = { onBack, onPlayAll, onDownloadBatch };
  const onSelectAlbum = (id: string) => onOpen({ type: "album", id });
  const onSelectPlaylist = (id: string) => onOpen({ type: "playlist", id });
  return (
    <div {...swipeBackHandlers}>
      {target.type === "artist" ? (
        <ArtistView
          key={target.id}
          artistId={target.id}
          onBack={onBack}
          onPlayAll={onPlayAll}
          onSelectAlbum={onSelectAlbum}
          onSelectArtist={(id) => onOpen({ type: "artist", id })}
        />
      ) : target.type === "mood" ? (
        <MoodView
          key={target.params ?? target.id}
          {...target}
          {...shared}
          onSelectAlbum={onSelectAlbum}
          onSelectPlaylist={onSelectPlaylist}
        />
      ) : target.type === "songs" ? (
        <SongListPage
          key={target.id}
          title={target.title}
          subtitle={target.subtitle}
          tracks={target.tracks}
          numbered={target.numbered}
          onBack={onBack}
          onPlay={onPlayAll}
          onDownloadAll={onDownloadBatch}
        />
      ) : (
        <CollectionView key={target.id} type={target.type} id={target.id} {...shared} />
      )}
    </div>
  );
}
