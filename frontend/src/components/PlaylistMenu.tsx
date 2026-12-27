"use client";

import { ArrowUpDown, FolderInput, FolderMinus, Pencil, Pin, PinOff, Radio, Trash2 } from "lucide-react";
import { SheetItem } from "@/components/BottomSheet";
import type { PlaylistSummary } from "@/lib/library-groups";
import type { PlaylistFolder } from "@/lib/types";

export interface PlaylistActions {
  folders: PlaylistFolder[];
  pinnedIds: Set<string>;
  onTogglePin: (playlist: PlaylistSummary) => void;
  onSetFolder: (id: string | number, folderId: string) => void;
  onToggleExcludeFromTaste: (id: string | number, exclude: boolean) => void;
  onDelete: (playlist: PlaylistSummary) => void;
}

interface PlaylistMenuProps extends PlaylistActions {
  playlist: PlaylistSummary;
  onClose: () => void;
  onRename?: () => void;
  onSmartReorder?: () => void;
}

/** The options for a playlist, both in Library and on its own page. */
export function PlaylistMenu({
  playlist,
  folders,
  pinnedIds,
  onClose,
  onTogglePin,
  onSetFolder,
  onToggleExcludeFromTaste,
  onDelete,
  onRename,
  onSmartReorder,
}: PlaylistMenuProps) {
  const pinned = pinnedIds.has(String(playlist.id));
  const pick = (action: () => void) => () => {
    onClose();
    action();
  };
  return (
    <>
      {onRename && <SheetItem icon={Pencil} label="Rename" onSelect={pick(onRename)} />}
      <SheetItem
        icon={pinned ? PinOff : Pin}
        label={pinned ? "Unpin" : "Pin to the top"}
        onSelect={pick(() => onTogglePin(playlist))}
      />
      {onSmartReorder && (
        <SheetItem
          icon={ArrowUpDown}
          label="Smart reorder"
          detail="Puts songs with a similar tempo and key together"
          onSelect={pick(onSmartReorder)}
        />
      )}
      <SheetItem
        icon={Radio}
        label={playlist.excludeFromTaste ? "Use for my mixes" : "Don’t use for my mixes"}
        detail={playlist.excludeFromTaste ? undefined : "Good for sleep sounds or kids’ songs"}
        onSelect={pick(() => onToggleExcludeFromTaste(playlist.id, !playlist.excludeFromTaste))}
      />
      {folders
        .filter((folder) => folder.id !== playlist.folderId)
        .map((folder) => (
          <SheetItem
            key={folder.id}
            icon={FolderInput}
            label={`Move to ${folder.name}`}
            onSelect={pick(() => onSetFolder(playlist.id, folder.id))}
          />
        ))}
      {playlist.folderId && (
        <SheetItem icon={FolderMinus} label="Take out of folder" onSelect={pick(() => onSetFolder(playlist.id, ""))} />
      )}
      <SheetItem icon={Trash2} label="Delete playlist" danger onSelect={pick(() => onDelete(playlist))} />
    </>
  );
}
