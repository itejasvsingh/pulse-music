"use client";

import { createContext, useContext } from "react";
import { TrackRow } from "@/components/TrackRow";
import type { Track } from "@/lib/types";

/** What every song row needs to know and do, provided once by the page. */
export interface SongActions {
  currentTrackId: string | undefined;
  isPlaying: boolean;
  likedIdSet: Set<string>;
  offlineIdSet: Set<string>;
  downloadProgress: Record<string, number>;
  downloadStatus: Record<string, string>;
  downloadErrors: Record<string, boolean>;
  onPlayNext: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onSwipeLike: (track: Track) => void;
  onDownload: (track: Track) => void;
  onCancelDownload: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onGoToArtist: (track: Track) => void;
  onGoToAlbum: (track: Track) => void;
}

const SongActionsContext = createContext<SongActions | null>(null);
export const SongActionsProvider = SongActionsContext.Provider;

export function useSongActions(): SongActions {
  const actions = useContext(SongActionsContext);
  if (!actions) throw new Error("SongRow needs a SongActionsProvider");
  return actions;
}

interface SongRowProps {
  track: Track;
  onPlay: () => void;
  /** Position in a chart. */
  rank?: number;
  onRemove?: (track: Track) => void;
  removeLabel?: string;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}

export function SongRow({ track, onPlay, rank, onRemove, removeLabel, onMoveUp, onMoveDown }: SongRowProps) {
  const { currentTrackId, likedIdSet, offlineIdSet, downloadProgress, downloadStatus, downloadErrors, ...actions } =
    useSongActions();
  return (
    <TrackRow
      {...actions}
      track={track}
      rank={rank}
      isActive={currentTrackId === track.id}
      isLiked={likedIdSet.has(track.id)}
      isDownloaded={offlineIdSet.has(track.id)}
      downloadProgress={downloadProgress[track.id]}
      downloadStatus={downloadStatus[track.id]}
      downloadError={downloadErrors[track.id]}
      enableSwipeLike={!onRemove}
      onPlay={onPlay}
      onRemove={onRemove}
      removeLabel={removeLabel}
      onMoveUp={onMoveUp}
      onMoveDown={onMoveDown}
    />
  );
}
