"use client";

import { motion } from "framer-motion";
import { Disc3, ListPlus, ListX, Moon, Share2, Trash2, User, type LucideIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import type { SleepTimerState } from "@/components/NowPlayingSheet";
import { songTitle } from "@/lib/format";
import { PULSE_SPRING } from "@/lib/motion";
import type { Track } from "@/lib/types";

type SleepChoice = { mode: "minutes"; minutes: number } | { mode: "end_of_track" } | null;

const SLEEP_CHOICES: Array<{ label: string; choice: SleepChoice }> = [
  { label: "Off", choice: null },
  { label: "15 min", choice: { mode: "minutes", minutes: 15 } },
  { label: "30 min", choice: { mode: "minutes", minutes: 30 } },
  { label: "1 hour", choice: { mode: "minutes", minutes: 60 } },
  { label: "End of song", choice: { mode: "end_of_track" } },
];

interface SongMenuProps {
  track: Track;
  sleepTimer: SleepTimerState;
  sleepLabel: string | null;
  playlists: Array<{ id: string | number; name: string }>;
  onClose: () => void;
  onSetSleepTimer: (choice: SleepChoice) => void;
  onAddToPlaylist: () => void;
  onGoToArtist?: () => void;
  onGoToAlbum?: () => void;
  onShare?: () => void;
  onDeleteDownload?: () => void;
  onRemoveFromPlaylist?: (playlistId: string | number) => void;
}

/** The player's less-used actions, in a sheet over the player. */
export function SongMenu({
  track,
  sleepTimer,
  sleepLabel,
  playlists,
  onClose,
  onSetSleepTimer,
  onAddToPlaylist,
  onGoToArtist,
  onGoToAlbum,
  onShare,
  onDeleteDownload,
  onRemoveFromPlaylist,
}: SongMenuProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    sheetRef.current?.focus();
    return () => opener?.focus?.();
  }, []);

  const item = (Icon: LucideIcon, label: string, action: (() => void) | undefined, danger = false) =>
    action && (
      <button
        key={label}
        type="button"
        onClick={() => {
          onClose();
          action();
        }}
        className={`flex min-h-[3.25rem] w-full items-center gap-4 rounded-2xl px-4 text-left text-base font-medium active:bg-white/10 ${
          danger ? "text-rose-300" : "text-white"
        }`}
      >
        <Icon className="h-[22px] w-[22px] shrink-0" />
        <span className="truncate">{label}</span>
      </button>
    );

  return (
    <motion.div
      data-no-sheet-drag
      className="absolute inset-0 z-30 flex items-end justify-center bg-black/50"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={onClose}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <motion.div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Options for ${track.title}`}
        tabIndex={-1}
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={PULSE_SPRING}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[85%] w-full max-w-lg overflow-y-auto rounded-t-[2rem] bg-[#2b2740] px-2.5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 outline-none"
      >
        <div className="px-4 pb-3">
          <p className="truncate text-lg font-semibold tracking-tight">{songTitle(track.title)}</p>
          <p className="truncate text-sm text-white/70">
            {track.artist} · from {track.source === "saavn" ? "Saavn" : "YouTube"}
          </p>
        </div>
        {item(ListPlus, "Add to playlist", onAddToPlaylist)}
        {item(User, "Go to artist", onGoToArtist)}
        {item(Disc3, "Go to album", onGoToAlbum)}
        {item(Share2, "Share song card", onShare)}
        <div className="px-4 py-3">
          <p className="flex items-center gap-4 text-base font-medium">
            <Moon className="h-[22px] w-[22px]" />
            Sleep timer
            {sleepLabel && <span className="ml-auto text-sm text-white/70">{sleepLabel}</span>}
          </p>
          <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4">
            {SLEEP_CHOICES.map(({ label, choice }) => {
              const active =
                choice === null ? sleepTimer === null : choice.mode === "end_of_track" && sleepTimer?.mode === "end_of_track";
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    onSetSleepTimer(choice);
                    onClose();
                  }}
                  className={`h-11 shrink-0 rounded-2xl px-4 text-sm font-medium ${
                    active ? "bg-white text-zinc-950" : "bg-white/12 text-white"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
        {onRemoveFromPlaylist &&
          playlists.map((playlist) => (
            <div key={String(playlist.id)}>
              {item(ListX, `Remove from ${playlist.name}`, () => onRemoveFromPlaylist(playlist.id), true)}
            </div>
          ))}
        {item(Trash2, "Delete download", onDeleteDownload, true)}
        <button
          type="button"
          onClick={onClose}
          className="mt-2 h-[3.25rem] w-full rounded-2xl bg-white/12 text-base font-semibold"
        >
          Close
        </button>
      </motion.div>
    </motion.div>
  );
}
