"use client";

import { CloudDownload, Loader2, ShieldCheck, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { SheetItem } from "@/components/BottomSheet";
import { ConfirmSheet } from "@/components/Dialogs";
import { DownloadProgress, UpgradeProgressCard } from "@/components/DownloadProgress";
import { SongListPage } from "@/components/SongListPage";
import type { UpgradeProgress } from "@/hooks/useDownloadUpgrades";
import { useSwipeBack } from "@/hooks/useSwipeBack";
import type { BulkDownloadProgress } from "@/lib/bulkDownload";
import { toTrack, type OfflineMetaRecord } from "@/lib/db";
import { formatBytes } from "@/lib/format";
import type { StoragePersistenceStatus } from "@/lib/offline";
import { isAppleMobile, isInstalled } from "@/lib/platform";
import type { Track } from "@/lib/types";

interface DownloadsTabProps {
  downloadingSongs: Track[];
  bulkProgress: BulkDownloadProgress | null;
  onCancelBulkDownload: () => void;
  upgrade: UpgradeProgress | null;
  onStopUpgrade: () => void;
  offlineRecords: OfflineMetaRecord[];
  totalOfflineBytes: number;
  storagePersistence: StoragePersistenceStatus;
  onRequestPersistence: () => void;
  missingManifestTracksCount: number;
  restoringDownloads: boolean;
  onRestoreDownloads: () => void;
  onClearAllDownloads: () => void;
  onBack: () => void;
  onPlayAll: (tracks: Track[], index: number, shuffle?: boolean) => void;
  onDeleteOffline: (track: Track) => void;
}

export function DownloadsTab({
  downloadingSongs,
  bulkProgress,
  onCancelBulkDownload,
  upgrade,
  onStopUpgrade,
  offlineRecords,
  totalOfflineBytes,
  storagePersistence,
  onRequestPersistence,
  missingManifestTracksCount,
  restoringDownloads,
  onRestoreDownloads,
  onClearAllDownloads,
  onBack,
  onPlayAll,
  onDeleteOffline,
}: DownloadsTabProps) {
  const [confirming, setConfirming] = useState(false);
  const tracks = useMemo(
    () => [...offlineRecords].sort((a, b) => b.downloadedAt - a.downloadedAt).map(toTrack),
    [offlineRecords]
  );
  const count = `${tracks.length} ${tracks.length === 1 ? "song" : "songs"}`;
  // Safari clears a website's storage after a week away. An installed app keeps it.
  const atRisk = tracks.length > 0 && isAppleMobile() && !isInstalled();

  return (
    <div {...useSwipeBack(onBack, true)}>
      <SongListPage
        title="Downloads"
        subtitle={tracks.length > 0 ? formatBytes(totalOfflineBytes) : undefined}
        tracks={tracks}
        onBack={onBack}
        onPlay={onPlayAll}
        onRemove={onDeleteOffline}
        removeLabel="Delete download"
        emptyTitle={downloadingSongs.length > 0 ? "" : "No downloads yet"}
        emptyText={downloadingSongs.length > 0 ? "" : "Choose Download in any song’s menu to play it without internet."}
        menu={
          tracks.length > 0
            ? (close) => (
                <>
                  {storagePersistence === "best-effort" && (
                    <SheetItem
                      icon={ShieldCheck}
                      label="Protect my downloads"
                      detail="Asks the browser not to delete them when space is low"
                      onSelect={() => {
                        close();
                        onRequestPersistence();
                      }}
                    />
                  )}
                  <SheetItem
                    icon={Trash2}
                    label="Delete all downloads"
                    danger
                    onSelect={() => {
                      close();
                      setConfirming(true);
                    }}
                  />
                </>
              )
            : undefined
        }
      >
        <DownloadProgress songs={downloadingSongs} bulk={bulkProgress} onCancelBulk={onCancelBulkDownload} />
        {upgrade && <UpgradeProgressCard upgrade={upgrade} onStop={onStopUpgrade} />}
        {atRisk && (
          <p className="mt-4 rounded-2xl bg-amber-500/12 px-4 py-3 text-[0.94rem] text-amber-900 dark:text-amber-200">
            Safari may delete these after 7 days without opening Pulse. To keep them, tap Share, then Add to Home Screen.
          </p>
        )}
        {missingManifestTracksCount > 0 && (
          <button
            type="button"
            disabled={restoringDownloads}
            onClick={onRestoreDownloads}
            className="mt-4 flex min-h-14 w-full items-center gap-4 rounded-2xl bg-zinc-200/70 px-4 py-2.5 text-left disabled:opacity-60 dark:bg-zinc-900"
          >
            {restoringDownloads ? <Loader2 className="h-6 w-6 shrink-0 animate-spin" /> : <CloudDownload className="h-6 w-6 shrink-0" />}
            <span>
              <span className="block text-base font-semibold tracking-tight">Download from your other device</span>
              <span className="block text-sm text-zinc-600 dark:text-zinc-300">
                {missingManifestTracksCount} {missingManifestTracksCount === 1 ? "song isn’t" : "songs aren’t"} on this one yet
              </span>
            </span>
          </button>
        )}
      </SongListPage>
      <ConfirmSheet
        open={confirming}
        title="Delete all downloads?"
        text={`${count} (${formatBytes(totalOfflineBytes)}) will be removed from this device. Your likes and playlists stay.`}
        confirmLabel="Delete all"
        onConfirm={onClearAllDownloads}
        onClose={() => setConfirming(false)}
      />
    </div>
  );
}
