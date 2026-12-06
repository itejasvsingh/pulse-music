"use client";

import { ArrowLeft, Disc3, Download, Music2, Play, Shuffle } from "lucide-react";
import { useEffect, useState } from "react";
import { TrackListSkeleton } from "@/components/Skeletons";
import { TrackRow } from "@/components/TrackRow";
import type { DiscoverAlbum, DiscoverArtist, Track } from "@/lib/types";

interface ArtistViewProps {
  artistId: string;
  onBack: () => void;
  onSelectArtist: (artistId: string) => void;
  onSelectAlbum: (albumId: string) => void;
  onPlayAll: (tracks: Track[], index: number, shuffle?: boolean) => void;
  onDownloadBatch: (tracks: Track[]) => void;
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
  onSwipeLike?: (track: Track) => void;
  onDownload: (track: Track) => void;
  onCancelDownload: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
}

export function ArtistView({
  artistId,
  onBack,
  onSelectArtist,
  onSelectAlbum,
  onPlayAll,
  onDownloadBatch,
  currentTrackId,
  isPlaying,
  likedIdSet,
  offlineIdSet,
  downloadProgress,
  downloadStatus,
  downloadErrors,
  onPlayNext,
  onAddToQueue,
  onToggleLike,
  onSwipeLike,
  onDownload,
  onCancelDownload,
  onAddToPlaylist,
}: ArtistViewProps) {
  const [loading, setLoading] = useState(true);
  const [artist, setArtist] = useState<DiscoverArtist | null>(null);
  const [topTracks, setTopTracks] = useState<Track[]>([]);
  const [albums, setAlbums] = useState<DiscoverAlbum[]>([]);
  const [singles, setSingles] = useState<DiscoverAlbum[]>([]);
  const [relatedArtists, setRelatedArtists] = useState<DiscoverArtist[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/home/artist?id=${encodeURIComponent(artistId)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || "Failed to load artist");
        return data as {
          artist: DiscoverArtist;
          topTracks: Track[];
          albums: DiscoverAlbum[];
          singles?: DiscoverAlbum[];
          relatedArtists: DiscoverArtist[];
        };
      })
      .then((data) => {
        if (cancelled) return;
        setArtist(data.artist);
        setTopTracks(data.topTracks ?? []);
        setAlbums(data.albums ?? []);
        setSingles(data.singles ?? []);
        setRelatedArtists(data.relatedArtists ?? []);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Could not load artist");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [artistId]);

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition active:scale-95"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Discover
      </button>

      {loading ? (
        <div className="space-y-4">
          <div className="flex items-center gap-4 animate-pulse">
            <div className="h-24 w-24 rounded-full bg-zinc-200 dark:bg-zinc-800" />
            <div className="space-y-2 flex-1">
              <div className="h-5 w-40 rounded bg-zinc-200 dark:bg-zinc-800" />
              <div className="h-3 w-24 rounded bg-zinc-100 dark:bg-zinc-900" />
            </div>
          </div>
          <TrackListSkeleton count={6} />
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      ) : (
        <>
          {/* Artist Header */}
          <div className="flex items-center gap-4">
            <div className="h-24 w-24 shrink-0 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 shadow-sm">
              {artist?.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={artist.image}
                  alt={artist.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-zinc-400">
                  <Music2 className="h-8 w-8" />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <h2 className="truncate text-xl font-bold text-zinc-950 dark:text-white">
                {artist?.name}
              </h2>
              {topTracks.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPlayAll(topTracks, 0, false)}
                    className="pulse-accent-btn inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition active:scale-95"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Play
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayAll(topTracks, 0, true)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition active:scale-95"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    Shuffle
                  </button>
                  <button
                    type="button"
                    onClick={() => onDownloadBatch(topTracks)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition active:scale-95"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download All
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Top Tracks */}
          {topTracks.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Top Songs
              </h3>
              <div className="space-y-1">
                {topTracks.map((track, idx) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    isActive={currentTrackId === track.id}
                    isPlaying={isPlaying}
                    isLiked={likedIdSet.has(track.id)}
                    isDownloaded={offlineIdSet.has(track.id)}
                    downloadProgress={downloadProgress[track.id]}
                    downloadStatus={downloadStatus[track.id]}
                    downloadError={downloadErrors[track.id]}
                    onPlay={() => onPlayAll(topTracks, idx, false)}
                    onPlayNext={onPlayNext}
                    onAddToQueue={onAddToQueue}
                    onToggleLike={onToggleLike}
                    enableSwipeLike={true}
                    onSwipeLike={onSwipeLike}
                    onDownload={onDownload}
                    onCancelDownload={onCancelDownload}
                    onAddToPlaylist={onAddToPlaylist}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Clickable Albums */}
          {albums.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Albums
              </h3>
              <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-2">
                {albums.map((alb) => (
                  <button
                    key={alb.id}
                    type="button"
                    onClick={() => onSelectAlbum(alb.id)}
                    className="w-32 shrink-0 space-y-1.5 text-left group transition active:scale-95"
                  >
                    <div className="h-32 w-32 overflow-hidden rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700 shadow-xs">
                      {alb.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={alb.image}
                          alt={alb.title}
                          className="h-full w-full object-cover transition group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-400">
                          <Disc3 className="h-8 w-8" />
                        </div>
                      )}
                    </div>
                    <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {alb.title}
                    </p>
                    {alb.year && (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {alb.year}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Clickable Singles & EPs */}
          {singles.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Singles &amp; EPs
              </h3>
              <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-2">
                {singles.map((alb) => (
                  <button
                    key={alb.id}
                    type="button"
                    onClick={() => onSelectAlbum(alb.id)}
                    className="w-32 shrink-0 space-y-1.5 text-left group transition active:scale-95"
                  >
                    <div className="h-32 w-32 overflow-hidden rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700 shadow-xs">
                      {alb.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={alb.image}
                          alt={alb.title}
                          className="h-full w-full object-cover transition group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-400">
                          <Disc3 className="h-8 w-8" />
                        </div>
                      )}
                    </div>
                    <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {alb.title}
                    </p>
                    {alb.year && (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {alb.year}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Similar Artists */}
          {relatedArtists.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Similar Artists
              </h3>
              <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-2">
                {relatedArtists.map((rel) => (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => onSelectArtist(rel.id)}
                    className="flex w-20 shrink-0 flex-col items-center gap-1.5 text-center transition active:scale-95"
                  >
                    <div className="h-16 w-16 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700">
                      {rel.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={rel.image}
                          alt={rel.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-400">
                          <Music2 className="h-5 w-5" />
                        </div>
                      )}
                    </div>
                    <p className="w-full truncate text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                      {rel.name}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
