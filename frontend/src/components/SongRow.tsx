"use client";

import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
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

const HANDLERS = [
  "onPlayNext",
  "onAddToQueue",
  "onToggleLike",
  "onSwipeLike",
  "onDownload",
  "onCancelDownload",
  "onAddToPlaylist",
  "onGoToArtist",
  "onGoToAlbum",
] as const;
type Handler = (typeof HANDLERS)[number];

const SongActionsContext = createContext<SongActions | null>(null);

/** Calls the newest version of a function without being a new function each time. */
function useStable<A extends unknown[]>(fn: ((...args: A) => void) | undefined): ((...args: A) => void) | undefined {
  const latest = useRef(fn);
  useLayoutEffect(() => {
    latest.current = fn;
  });
  const stable = useCallback((...args: A) => latest.current?.(...args), []);
  return fn && stable;
}

export function SongActionsProvider({ value, children }: { value: SongActions; children: ReactNode }) {
  const latest = useRef(value);
  useLayoutEffect(() => {
    latest.current = value;
  });
  // The page makes new functions whenever it draws; without this every row would redraw with it
  const [handlers] = useState(() => {
    const call = (name: Handler) => (track: Track) => latest.current[name](track);
    return Object.fromEntries(HANDLERS.map((name) => [name, call(name)])) as Pick<SongActions, Handler>;
  });
  const { currentTrackId, isPlaying, likedIdSet, offlineIdSet, downloadProgress, downloadStatus, downloadErrors } = value;
  const stable = useMemo(
    () => ({ currentTrackId, isPlaying, likedIdSet, offlineIdSet, downloadProgress, downloadStatus, downloadErrors, ...handlers }),
    [currentTrackId, isPlaying, likedIdSet, offlineIdSet, downloadProgress, downloadStatus, downloadErrors, handlers]
  );
  return <SongActionsContext.Provider value={stable}>{children}</SongActionsContext.Provider>;
}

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
  const { currentTrackId, isPlaying, likedIdSet, offlineIdSet, downloadProgress, downloadStatus, downloadErrors, ...actions } =
    useSongActions();
  const isActive = currentTrackId === track.id;
  const stablePlay = useStable(onPlay);
  const stableRemove = useStable(onRemove);
  const stableMoveUp = useStable(onMoveUp);
  const stableMoveDown = useStable(onMoveDown);
  return (
    <TrackRow
      {...actions}
      track={track}
      rank={rank}
      isActive={isActive}
      isPlaying={isActive && isPlaying}
      isLiked={likedIdSet.has(track.id)}
      isDownloaded={offlineIdSet.has(track.id)}
      downloadProgress={downloadProgress[track.id]}
      downloadStatus={downloadStatus[track.id]}
      downloadError={downloadErrors[track.id]}
      enableSwipeLike={!onRemove}
      onPlay={stablePlay!}
      onRemove={stableRemove}
      removeLabel={removeLabel}
      onMoveUp={stableMoveUp}
      onMoveDown={stableMoveDown}
    />
  );
}
