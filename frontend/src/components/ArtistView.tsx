"use client";

import { ArrowLeft, Disc3, Loader2, Music2, Play, Shuffle } from "lucide-react";
import { useEffect, useState } from "react";
import { formatDuration } from "@/lib/format";
import type { DeezerAlbum, DeezerArtist, DeezerTrack } from "@/lib/types";

interface ArtistViewProps {
  artistId: string;
  unavailableIds: Set<string>;
  resolvingId: string | null;
  onBack: () => void;
  onSelectArtist: (artistId: string) => void;
  onPlayTrack: (track: DeezerTrack, list: DeezerTrack[], index: number) => void;
  onPrefetchTrack: (track: DeezerTrack) => void;
  onPlayAll: (tracks: DeezerTrack[], shuffle: boolean) => void;
}

export function ArtistView({
  artistId,
  unavailableIds,
  resolvingId,
  onBack,
  onSelectArtist,
  onPlayTrack,
  onPrefetchTrack,
  onPlayAll,
}: ArtistViewProps) {
  const [loading, setLoading] = useState(true);
  const [artist, setArtist] = useState<DeezerArtist | null>(null);
  const [topTracks, setTopTracks] = useState<DeezerTrack[]>([]);
  const [albums, setAlbums] = useState<DeezerAlbum[]>([]);
  const [relatedArtists, setRelatedArtists] = useState<DeezerArtist[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/home/artist?id=${encodeURIComponent(artistId)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || "Failed to load artist");
        return data as {
          artist: DeezerArtist;
          topTracks: DeezerTrack[];
          albums: DeezerAlbum[];
          relatedArtists: DeezerArtist[];
        };
      })
      .then((data) => {
        if (cancelled) return;
        setArtist(data.artist);
        setTopTracks(data.topTracks ?? []);
        setAlbums(data.albums ?? []);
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
        className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Home
      </button>

      {loading ? (
        <div className="space-y-4 animate-pulse">
          <div className="flex items-center gap-4">
            <div className="h-24 w-24 rounded-full bg-zinc-200 dark:bg-zinc-800" />
            <div className="space-y-2 flex-1">
              <div className="h-5 w-40 rounded bg-zinc-200 dark:bg-zinc-800" />
              <div className="h-3 w-24 rounded bg-zinc-100 dark:bg-zinc-900" />
            </div>
          </div>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-14 rounded-2xl bg-zinc-100 dark:bg-zinc-900" />
          ))}
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      ) : (
        <>
          {/* Artist Header */}
          <div className="flex items-center gap-4">
            <div className="h-24 w-24 shrink-0 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700">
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
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPlayAll(topTracks, false)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-zinc-100 px-4 py-1.5 text-xs font-semibold text-white dark:text-zinc-900 hover:bg-zinc-800 dark:hover:bg-zinc-200"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Play
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayAll(topTracks, true)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    Shuffle
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Top Tracks */}
          {topTracks.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Top Tracks
              </h3>
              <div className="space-y-1">
                {topTracks.map((t, idx) => {
                  const isUnavail = unavailableIds.has(t.deezerId);
                  const isResolving = resolvingId === t.deezerId;
                  return (
                    <button
                      key={t.deezerId}
                      type="button"
                      disabled={isUnavail}
                      onPointerDown={() => onPrefetchTrack(t)}
                      onClick={() => onPlayTrack(t, topTracks, idx)}
                      className={`flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition ${
                        isUnavail
                          ? "opacity-50 cursor-not-allowed"
                          : "hover:bg-zinc-50 dark:hover:bg-zinc-900 active:bg-zinc-100 dark:active:bg-zinc-800"
                      }`}
                    >
                      <span className="w-5 text-center text-xs font-semibold text-zinc-400 tabular-nums">
                        {idx + 1}
                      </span>
                      <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-zinc-100 dark:bg-zinc-800">
                        {t.image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={t.image}
                            alt={t.title}
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-zinc-400">
                            <Music2 className="h-4 w-4" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                          {t.title}
                        </p>
                        <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                          {t.album || t.artist} · {formatDuration(t.duration)}
                        </p>
                      </div>
                      {isResolving && (
                        <Loader2 className="h-4 w-4 animate-spin text-zinc-400" />
                      )}
                      {isUnavail && (
                        <span className="rounded-md bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                          Not available
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Albums Row */}
          {albums.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Albums
              </h3>
              <div className="flex gap-3 overflow-x-auto pb-2">
                {albums.map((alb) => (
                  <div key={alb.id} className="w-28 shrink-0 space-y-1.5">
                    <div className="aspect-square overflow-hidden rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-700/70">
                      {alb.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={alb.image}
                          alt={alb.title}
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-400">
                          <Disc3 className="h-6 w-6" />
                        </div>
                      )}
                    </div>
                    <p className="truncate text-xs font-medium text-zinc-800 dark:text-zinc-200">
                      {alb.title}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Related Artists */}
          {relatedArtists.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Similar Artists
              </h3>
              <div className="flex gap-3 overflow-x-auto pb-2">
                {relatedArtists.map((rel) => (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => onSelectArtist(rel.id)}
                    className="w-24 shrink-0 space-y-1.5 text-center"
                  >
                    <div className="aspect-square overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-700/70">
                      {rel.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={rel.image}
                          alt={rel.name}
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-400">
                          <Music2 className="h-5 w-5" />
                        </div>
                      )}
                    </div>
                    <p className="truncate text-xs font-medium text-zinc-800 dark:text-zinc-200">
                      {rel.name}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
