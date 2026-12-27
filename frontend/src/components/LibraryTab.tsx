"use client";

import {
  ArrowDownToLine,
  CheckCircle2,
  FolderPlus,
  Link2,
  ListPlus,
  Loader2,
  MoreVertical,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  User,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { BottomSheet, SheetItem } from "@/components/BottomSheet";
import { Cover, CoverMosaic } from "@/components/Cover";
import type { DetailTarget } from "@/components/DetailView";
import { ConfirmSheet, NameSheet } from "@/components/Dialogs";
import { useLongPress } from "@/hooks/useLongPress";
import { PlaylistMenu, type PlaylistActions } from "@/components/PlaylistMenu";
import { ICON_BUTTON, ScreenHeader } from "@/components/ScreenHeader";
import { formatBytes } from "@/lib/format";
import { largeArtwork } from "@/lib/artwork-url";
import { savedAlbums, savedArtists, type PlaylistSummary, type SavedGroup } from "@/lib/library-groups";
import type { Track } from "@/lib/types";

type Section = "playlists" | "albums" | "artists";

interface LibraryTabProps {
  likes: Track[];
  downloadCount: number;
  downloadBytes: number;
  onRepeat: Track[];
  playlists: PlaylistSummary[];
  /** Every saved song: likes, playlists and downloads. */
  savedTracks: Track[];
  actions: PlaylistActions;
  syncStatus: "off" | "idle" | "syncing" | "synced" | "failed";
  onRetrySync: () => void;
  onOpenLikes: () => void;
  onOpenDownloads: () => void;
  onOpenPlaylist: (id: string | number) => void;
  onOpen: (target: DetailTarget) => void;
  onOpenSettings: () => void;
  onCreatePlaylist: (name: string) => void;
  onImportPlaylist: () => void;
  onCreateAiPlaylist: () => void;
  onCreateFolder: (name: string) => void;
  onDeleteFolder: (id: string) => void;
}

export function LibraryTab({
  likes,
  downloadCount,
  downloadBytes,
  onRepeat,
  playlists,
  savedTracks,
  actions,
  syncStatus,
  onRetrySync,
  onOpenLikes,
  onOpenDownloads,
  onOpenPlaylist,
  onOpen,
  onOpenSettings,
  onCreatePlaylist,
  onImportPlaylist,
  onCreateAiPlaylist,
  onCreateFolder,
  onDeleteFolder,
}: LibraryTabProps) {
  const [section, setSection] = useState<Section>("playlists");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [folderId, setFolderId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [naming, setNaming] = useState<"playlist" | "folder" | null>(null);
  const onLongPress = useLongPress();
  const [menuFor, setMenuFor] = useState<PlaylistSummary | null>(null);
  const [deletingFolder, setDeletingFolder] = useState(false);
  const { folders, pinnedIds } = actions;
  const folder = folders.find((f) => f.id === folderId) ?? null;

  const wanted = query.trim().toLowerCase();
  const albums = useMemo(() => savedAlbums(savedTracks), [savedTracks]);
  const artists = useMemo(() => savedArtists(savedTracks), [savedTracks]);
  const shownPlaylists = playlists
    .filter((p) => (!folder || p.folderId === folder.id) && p.name.toLowerCase().includes(wanted))
    .sort(
      (a, b) => Number(pinnedIds.has(String(b.id))) - Number(pinnedIds.has(String(a.id))) || b.createdAt - a.createdAt
    );
  const shownGroups = (section === "albums" ? albums : artists).filter((g) => g.title.toLowerCase().includes(wanted));
  const empty = section === "playlists" ? shownPlaylists.length === 0 : shownGroups.length === 0;

  const openGroup = (group: SavedGroup) =>
    onOpen({
      type: "songs",
      id: `${section}:${group.key}`,
      title: group.title,
      subtitle: section === "albums" ? group.subtitle : "Saved songs",
      tracks: group.tracks,
    });

  return (
    <div>
      <ScreenHeader title="Library">
        <button
          type="button"
          onClick={() => {
            setSearchOpen((open) => !open);
            setQuery("");
          }}
          aria-label="Search your library"
          aria-expanded={searchOpen}
          className={ICON_BUTTON}
        >
          <Search className="h-6 w-6" />
        </button>
        <button type="button" onClick={() => setAddOpen(true)} aria-label="Add a playlist or folder" aria-haspopup="dialog" className={ICON_BUTTON}>
          <Plus className="h-7 w-7" />
        </button>
        <button type="button" onClick={onOpenSettings} aria-label="Account and settings" className={ICON_BUTTON}>
          <User className="h-6 w-6" />
        </button>
      </ScreenHeader>

      {(syncStatus === "syncing" || syncStatus === "failed") && (
        <p className="mt-3 flex min-h-6 items-center gap-2 text-sm text-zinc-500 dark:text-zinc-400" role="status">
          {syncStatus === "syncing" ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Syncing your library
            </>
          ) : (
            <>
              Your latest changes aren&rsquo;t backed up yet.
              <button type="button" onClick={onRetrySync} className="font-semibold text-foreground underline underline-offset-4">
                Try again
              </button>
            </>
          )}
        </p>
      )}

      {searchOpen && (
        <div className="mt-4 flex h-14 items-center gap-3 rounded-[1.15rem] bg-zinc-200 pl-4 pr-1.5 dark:bg-zinc-900">
          <Search className="h-5 w-5 shrink-0 text-zinc-500 dark:text-zinc-400" />
          <input
            autoFocus
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={`Search your ${section}`}
            placeholder={`Search your ${section}`}
            className="min-w-0 flex-1 bg-transparent text-[1.06rem] outline-none placeholder:text-zinc-500 dark:placeholder:text-zinc-400 [&::-webkit-search-cancel-button]:hidden"
          />
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setQuery("");
            }}
            aria-label="Close search"
            className={ICON_BUTTON}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      {!wanted && !folder && (
        <div className="mt-5 grid h-[18rem] grid-cols-[1.22fr_1fr] grid-rows-2 gap-2.5 text-white">
          <button
            type="button"
            onClick={onOpenLikes}
            className="relative row-span-2 overflow-hidden rounded-[1.5rem] bg-[#7b1230] text-left transition active:scale-[0.98]"
          >
            {likes.length > 0 && (
              <span className="absolute inset-x-0 top-0 h-3/5 [mask-image:linear-gradient(#000_55%,transparent)]">
                <CoverMosaic images={likes.slice(0, 40).map((t) => t.image)} />
              </span>
            )}
            <span className="absolute inset-x-4 bottom-3.5">
              <span className="block text-[2.6rem] font-bold leading-none tracking-[-0.07em]">{likes.length}</span>
              <span className="mt-1.5 block text-xl font-semibold tracking-tight">Liked songs</span>
            </span>
          </button>
          <button
            type="button"
            onClick={onOpenDownloads}
            className="relative overflow-hidden rounded-[1.5rem] bg-[#0f5a43] text-left transition active:scale-[0.98]"
          >
            <ArrowDownToLine className="absolute left-4 top-4 h-6 w-6" />
            <span className="absolute inset-x-4 bottom-3.5">
              <span className="block text-xl font-semibold tracking-tight">Downloads</span>
              <span className="block truncate text-sm text-white/85">
                {downloadCount === 0
                  ? "Play offline"
                  : `${downloadCount} ${downloadCount === 1 ? "song" : "songs"}, ${formatBytes(downloadBytes)}`}
              </span>
            </span>
          </button>
          {onRepeat.length > 0 ? (
            <button
              type="button"
              onClick={() =>
                onOpen({ type: "songs", id: "on-repeat", title: "On repeat", subtitle: "Songs you play most", tracks: onRepeat })
              }
              className="relative overflow-hidden rounded-[1.5rem] bg-[#1c4a8c] text-left transition active:scale-[0.98]"
            >
              <span className="absolute inset-0 [mask-image:linear-gradient(#000_20%,transparent_90%)]">
                <Cover src={largeArtwork(onRepeat[0].image)} />
              </span>
              <span className="absolute inset-x-4 bottom-3.5 text-xl font-semibold tracking-tight">On repeat</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onCreateAiPlaylist}
              className="relative overflow-hidden rounded-[1.5rem] bg-[#4b2f8f] text-left transition active:scale-[0.98]"
            >
              <Sparkles className="absolute left-4 top-4 h-6 w-6" />
              <span className="absolute inset-x-4 bottom-3.5">
                <span className="block text-xl font-semibold tracking-tight">AI playlist</span>
                <span className="block truncate text-sm text-white/85">Just describe it</span>
              </span>
            </button>
          )}
        </div>
      )}

      <div className="mt-6 flex gap-6 text-lg font-semibold tracking-tight">
        {(["playlists", "albums", "artists"] as const).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={section === id}
            onClick={() => setSection(id)}
            className={`min-h-11 border-b-[3px] capitalize ${
              section === id ? "border-foreground" : "border-transparent text-zinc-500 dark:text-zinc-400"
            }`}
          >
            {id}
          </button>
        ))}
      </div>

      {section === "playlists" && folders.length > 0 && (
        <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4">
          {[{ id: null, name: "All" }, ...folders].map((f) => (
            <button
              key={f.id ?? "all"}
              type="button"
              aria-pressed={folderId === f.id}
              onClick={() => setFolderId(f.id)}
              className={`h-11 shrink-0 rounded-2xl px-4 text-[0.94rem] font-medium ${
                folderId === f.id ? "pulse-accent-btn" : "bg-zinc-200/70 dark:bg-zinc-900"
              }`}
            >
              {f.name}
            </button>
          ))}
          {folder && (
            <button type="button" onClick={() => setDeletingFolder(true)} aria-label={`Delete folder ${folder.name}`} className={ICON_BUTTON}>
              <Trash2 className="h-5 w-5" />
            </button>
          )}
        </div>
      )}

      {empty ? (
        <EmptySection section={section} searching={Boolean(wanted)} inFolder={Boolean(folder)} onCreate={() => setNaming("playlist")} />
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-x-3.5 gap-y-5 sm:grid-cols-3">
          {section === "playlists"
            ? shownPlaylists.map((playlist) => (
                <div key={playlist.id} className="relative min-w-0">
                  <button
                    type="button"
                    onClick={() => onOpenPlaylist(playlist.id)}
                    {...onLongPress(() => setMenuFor(playlist))}
                    className="block w-full select-none [-webkit-touch-callout:none] text-left transition active:scale-[0.98]">
                    <span className="mb-2.5 block aspect-square overflow-hidden rounded-[1.25rem]">
                      <CoverMosaic images={playlist.images} />
                    </span>
                    <span className="block truncate pr-9 text-base font-semibold tracking-tight">{playlist.name}</span>
                    <span className="flex items-center gap-1.5 pr-9 text-sm text-zinc-500 dark:text-zinc-400">
                      {pinnedIds.has(String(playlist.id)) && <Pin role="img" aria-label="Pinned" className="h-3.5 w-3.5 shrink-0 fill-current" />}
                      {playlist.downloaded && (
                        <CheckCircle2 role="img" aria-label="Downloaded" className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      )}
                      {playlist.count === null ? "In the cloud" : `${playlist.count} ${playlist.count === 1 ? "song" : "songs"}`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMenuFor(playlist)}
                    aria-label={`Options for ${playlist.name}`}
                    aria-haspopup="dialog"
                    className={`${ICON_BUTTON} absolute -right-2.5 bottom-0 text-zinc-500 dark:text-zinc-400`}
                  >
                    <MoreVertical className="h-5 w-5" />
                  </button>
                </div>
              ))
            : shownGroups.map((group) => (
                <button key={group.key} type="button" onClick={() => openGroup(group)} className="min-w-0 text-left transition active:scale-[0.98]">
                  <span className={`mb-2.5 block aspect-square overflow-hidden ${section === "artists" ? "rounded-full" : "rounded-[1.25rem]"}`}>
                    <Cover src={group.image} />
                  </span>
                  <span className={`block truncate text-base font-semibold tracking-tight ${section === "artists" ? "text-center" : ""}`}>{group.title}</span>
                  <span className={`block truncate text-sm text-zinc-500 dark:text-zinc-400 ${section === "artists" ? "text-center" : ""}`}>{group.subtitle}</span>
                </button>
              ))}
        </div>
      )}

      <BottomSheet open={addOpen} onClose={() => setAddOpen(false)} label="Add to your library">
        {(
          [
            [ListPlus, "New playlist", "Start with a name", () => setNaming("playlist")],
            [Link2, "Import a playlist", "From a Spotify or YouTube Music link", onImportPlaylist],
            [Sparkles, "AI playlist", "Describe what you want to hear", onCreateAiPlaylist],
            [FolderPlus, "New folder", "Group playlists together", () => setNaming("folder")],
          ] as const
        ).map(([icon, label, detail, action]) => (
          <SheetItem
            key={label}
            icon={icon}
            label={label}
            detail={detail}
            onSelect={() => {
              setAddOpen(false);
              action();
            }}
          />
        ))}
      </BottomSheet>

      <BottomSheet open={menuFor !== null} onClose={() => setMenuFor(null)} label={`Options for ${menuFor?.name ?? "playlist"}`}>
        {menuFor && (
          <>
            <p className="truncate px-4 pb-2 text-lg font-semibold tracking-tight">{menuFor.name}</p>
            <PlaylistMenu {...actions} playlist={menuFor} onClose={() => setMenuFor(null)} />
          </>
        )}
      </BottomSheet>

      <NameSheet
        key={naming}
        open={naming !== null}
        title={naming === "folder" ? "New folder" : "New playlist"}
        placeholder={naming === "folder" ? "Road trips" : "Late drive"}
        submitLabel="Create"
        onSubmit={naming === "folder" ? onCreateFolder : onCreatePlaylist}
        onClose={() => setNaming(null)}
      />
      <ConfirmSheet
        open={deletingFolder}
        title={`Delete the folder “${folder?.name ?? ""}”?`}
        text="The playlists in it are kept."
        confirmLabel="Delete folder"
        onConfirm={() => {
          if (folder) onDeleteFolder(folder.id);
          setFolderId(null);
        }}
        onClose={() => setDeletingFolder(false)}
      />
    </div>
  );
}

function EmptySection({
  section,
  searching,
  inFolder,
  onCreate,
}: {
  section: Section;
  searching: boolean;
  inFolder: boolean;
  onCreate: () => void;
}) {
  const [title, text] = searching
    ? ["No matches", `None of your ${section} have that name.`]
    : inFolder
      ? ["This folder is empty", "Use the menu on a playlist to move it here."]
      : section === "playlists"
        ? ["No playlists yet", "Make one, or bring yours over from Spotify."]
        : [`No ${section} yet`, `The ${section} of songs you like or save show up here.`];
  return (
    <div className="space-y-1 py-14 text-center">
      <p className="text-lg font-semibold tracking-tight">{title}</p>
      <p className="text-balance text-base text-zinc-500 dark:text-zinc-400">{text}</p>
      {section === "playlists" && !searching && !inFolder && (
        <button type="button" onClick={onCreate} className="pulse-accent-btn mt-4 h-12 rounded-2xl px-6 font-semibold">
          New playlist
        </button>
      )}
    </div>
  );
}
