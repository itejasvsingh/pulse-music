"use client";

import { useState } from "react";
import { NameSheet } from "@/components/Dialogs";
import { PlaylistMenu, type PlaylistActions } from "@/components/PlaylistMenu";
import { SongListPage } from "@/components/SongListPage";
import { useSwipeBack } from "@/hooks/useSwipeBack";
import type { PlaylistSummary } from "@/lib/library-groups";
import type { Track } from "@/lib/types";

interface PlaylistViewProps {
  playlist: PlaylistSummary;
  tracks: Track[];
  actions: PlaylistActions;
  onBack: () => void;
  onPlayAll: (tracks: Track[], index: number, shuffle?: boolean) => void;
  onDownloadBatch: (tracks: Track[]) => void;
  onRename: (name: string) => void;
  onSmartReorder: () => void;
  onMoveTrack: (index: number, delta: -1 | 1) => void;
  onRemoveTrack: (track: Track) => void;
}

/** One of the user's own playlists. */
export function PlaylistView({
  playlist,
  tracks,
  actions,
  onBack,
  onPlayAll,
  onDownloadBatch,
  onRename,
  onSmartReorder,
  onMoveTrack,
  onRemoveTrack,
}: PlaylistViewProps) {
  const [renaming, setRenaming] = useState(false);
  return (
    <div {...useSwipeBack(onBack, true)}>
      <SongListPage
        title={playlist.name}
        tracks={tracks}
        onBack={onBack}
        onPlay={onPlayAll}
        onDownloadAll={onDownloadBatch}
        onRemove={onRemoveTrack}
        removeLabel="Remove from this playlist"
        onMove={onMoveTrack}
        emptyTitle="No songs yet"
        emptyText="Use the menu on any song and choose Add to playlist."
        menu={(close) => (
          <PlaylistMenu
            {...actions}
            playlist={playlist}
            onClose={close}
            onRename={() => setRenaming(true)}
            onSmartReorder={tracks.length > 2 ? onSmartReorder : undefined}
          />
        )}
      />
      <NameSheet
        open={renaming}
        title="Rename playlist"
        placeholder="Playlist name"
        initialName={playlist.name}
        submitLabel="Rename"
        onSubmit={onRename}
        onClose={() => setRenaming(false)}
      />
    </div>
  );
}
