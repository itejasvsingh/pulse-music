"use client";

import { SongListPage } from "@/components/SongListPage";
import { useSwipeBack } from "@/hooks/useSwipeBack";
import type { Track } from "@/lib/types";

interface LikesTabProps {
  likes: Track[];
  onBack: () => void;
  onPlayAll: (tracks: Track[], index: number, shuffle?: boolean) => void;
  onDownloadBatch: (tracks: Track[]) => void;
}

export function LikesTab({ likes, onBack, onPlayAll, onDownloadBatch }: LikesTabProps) {
  return (
    <div {...useSwipeBack(onBack, true)}>
      <SongListPage
        title="Liked songs"
        tracks={likes}
        onBack={onBack}
        onPlay={onPlayAll}
        onDownloadAll={onDownloadBatch}
        emptyTitle="No liked songs yet"
        emptyText="Tap the heart on any song and it’s saved here."
      />
    </div>
  );
}
