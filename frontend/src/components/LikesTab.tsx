"use client";

import { Download, Heart, Play } from "lucide-react";
import { TrackRow } from "@/components/TrackRow";
import { VirtualizedTrackList } from "@/components/VirtualizedTrackList";
import type { Track } from "@/lib/types";

interface LikesTabProps {
  activeLikes: Track[];
  currentTrackId: string | undefined;
  isPlaying: boolean;
  offlineIdSet: Set<string>;
  downloadProgress: Record<string, number>;
  downloadStatus: Record<string, string>;
  downloadErrors: Record<string, boolean>;
  onDownloadBatch: (tracks: Track[]) => void;
  onPlayAll: (tracks: Track[], index: number) => void;
  onPlayNext: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onDownload: (track: Track) => void;
  onCancelDownload: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
}

export function LikesTab({
  activeLikes,
  currentTrackId,
  isPlaying,
  offlineIdSet,
  downloadProgress,
  downloadStatus,
  downloadErrors,
  onDownloadBatch,
  onPlayAll,
  onPlayNext,
  onAddToQueue,
  onToggleLike,
  onDownload,
  onCancelDownload,
  onAddToPlaylist,
}: LikesTabProps) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
            Liked Songs
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {activeLikes.length} {activeLikes.length === 1 ? "track" : "tracks"}
          </p>
        </div>
        {activeLikes.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onDownloadBatch(activeLikes)}
              className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 transition hover:bg-zinc-100 dark:hover:bg-zinc-700 active:scale-95"
            >
              <Download className="h-3.5 w-3.5" />
              Download all
            </button>
            <button
              type="button"
              onClick={() => onPlayAll(activeLikes, 0)}
              className="inline-flex items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-zinc-100 px-4 py-2 text-xs font-semibold text-white dark:text-zinc-900 transition hover:bg-zinc-800 dark:hover:bg-zinc-200 active:scale-95"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Play All
            </button>
          </div>
        )}
      </div>

      {activeLikes.length === 0 ? (
        <div className="py-16 text-center space-y-2">
          <Heart className="mx-auto h-8 w-8 text-zinc-300 dark:text-zinc-700" />
          <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            No liked tracks yet
          </p>
          <p className="text-xs text-zinc-400">
            Tap the heart icon on any song to save it here.
          </p>
        </div>
      ) : (
        <VirtualizedTrackList
          items={activeLikes}
          getKey={(track) => track.id}
          renderItem={(track, idx) => (
            <TrackRow
              track={track}
              isActive={currentTrackId === track.id}
              isPlaying={isPlaying}
              isLiked={true}
              isDownloaded={offlineIdSet.has(track.id)}
              downloadProgress={downloadProgress[track.id]}
              downloadStatus={downloadStatus[track.id]}
              downloadError={downloadErrors[track.id]}
              onPlay={() => onPlayAll(activeLikes, idx)}
              onPlayNext={onPlayNext}
              onAddToQueue={onAddToQueue}
              onToggleLike={onToggleLike}
              onDownload={onDownload}
              onCancelDownload={onCancelDownload}
              onAddToPlaylist={onAddToPlaylist}
            />
          )}
        />
      )}
    </div>
  );
}
