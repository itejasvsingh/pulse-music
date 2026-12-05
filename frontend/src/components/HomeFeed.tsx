"use client";

import { Loader2, Music2, Play, Shuffle, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { db } from "@/lib/db";
import { formatDuration } from "@/lib/format";
import type { DeezerArtist, DeezerGenre, DeezerTrack, Track } from "@/lib/types";

interface HomeFeedData {
  globalTop50: DeezerTrack[];
  indiaChart: DeezerTrack[];
  genres: DeezerGenre[];
  trendingArtists: DeezerArtist[];
  stale?: boolean;
}

interface HomeFeedProps {
  recentlyPlayed: Track[];
  onPlayRecent: (tracks: Track[], index: number) => void;
  onClearRecent: () => void;
  unavailableIds: Set<string>;
  resolvingId: string | null;
  onSelectArtist: (artistId: string) => void;
  onPlayTrack: (track: DeezerTrack, list: DeezerTrack[], index: number) => void;
  onPrefetchTrack: (track: DeezerTrack) => void;
  onPlayAll: (tracks: DeezerTrack[], shuffle: boolean) => void;
}

export function HomeFeed({
  recentlyPlayed,
  onPlayRecent,
  onClearRecent,
  unavailableIds,
  resolvingId,
  onSelectArtist,
  onPlayTrack,
  onPrefetchTrack,
  onPlayAll,
}: HomeFeedProps) {
  const [feed, setFeed] = useState<HomeFeedData | null>(null);
  const [loading, setLoading] = useState(true);
  const [offlineFallback, setOfflineFallback] = useState(false);

  const [selectedGenreId, setSelectedGenreId] = useState<string | null>(null);
  const [genreTracks, setGenreTracks] = useState<DeezerTrack[]>([]);
  const [genreLoading, setGenreLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      // Load cached Home immediately if available
      const cached = await db.homeCache.get("home").catch(() => undefined);
      if (!cancelled && cached?.data) {
        setFeed(cached.data as HomeFeedData);
        setLoading(false);
      }

      try {
        const res = await fetch("/api/home");
        if (!res.ok) throw new Error("Home fetch failed");
        const data = (await res.json()) as HomeFeedData;
        if (cancelled) return;
        setFeed(data);
        setOfflineFallback(Boolean(data.stale));
        await db.homeCache
          .put({ key: "home", data, updatedAt: Date.now() })
          .catch(() => {});
      } catch {
        if (!cancelled && cached?.data) {
          setOfflineFallback(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSelectGenre = async (genreId: string | null) => {
    setSelectedGenreId(genreId);
    if (!genreId) {
      setGenreTracks([]);
      return;
    }
    setGenreLoading(true);
    try {
      const res = await fetch(`/api/home/genre?id=${encodeURIComponent(genreId)}`);
      if (!res.ok) throw new Error("Failed");
      const data = (await res.json()) as { tracks?: DeezerTrack[] };
      setGenreTracks(data.tracks ?? []);
    } catch {
      setGenreTracks([]);
    } finally {
      setGenreLoading(false);
    }
  };

  if (loading && !feed) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="flex gap-2 overflow-hidden">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-8 w-20 shrink-0 rounded-full bg-zinc-100 dark:bg-zinc-800" />
          ))}
        </div>
        <div className="flex gap-3 overflow-hidden">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 w-24 shrink-0 rounded-2xl bg-zinc-100 dark:bg-zinc-800" />
          ))}
        </div>
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-14 rounded-2xl bg-zinc-100 dark:bg-zinc-900" />
          ))}
        </div>
      </div>
    );
  }

  if (!feed) {
    return (
      <div className="py-12 text-center space-y-2">
        <WifiOff className="mx-auto h-7 w-7 text-zinc-300 dark:text-zinc-600" />
        <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          Home unavailable offline
        </p>
        <p className="text-xs text-zinc-400">
          Connect once to cache charts, or play from your Downloads tab.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {offlineFallback && (
        <div className="flex items-center gap-2 rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200">
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>Offline — showing last cached Home charts.</span>
        </div>
      )}

      {/* Recently Played (local only) */}
      {recentlyPlayed.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
              Recently Played
            </h2>
            <button
              type="button"
              onClick={onClearRecent}
              className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              Clear
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {recentlyPlayed.map((t, idx) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onPlayRecent(recentlyPlayed, idx)}
                className="w-28 shrink-0 space-y-1.5 text-left"
              >
                <div className="aspect-square overflow-hidden rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-700/70">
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
                      <Music2 className="h-5 w-5" />
                    </div>
                  )}
                </div>
                <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  {t.title}
                </p>
                <p className="truncate text-[11px] text-zinc-500">{t.artist}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Genres Chips */}
      {feed.genres.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => handleSelectGenre(null)}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              selectedGenreId === null
                ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900"
                : "bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700"
            }`}
          >
            All Charts
          </button>
          {feed.genres.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => handleSelectGenre(g.id)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                selectedGenreId === g.id
                  ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900"
                  : "bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700"
              }`}
            >
              {g.name}
            </button>
          ))}
        </div>
      )}

      {/* Genre Tracks View when a genre chip is selected */}
      {selectedGenreId ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
              {feed.genres.find((g) => g.id === selectedGenreId)?.name || "Genre"}{" "}
              Top Tracks
            </h2>
            {genreTracks.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onPlayAll(genreTracks, false)}
                  className="inline-flex items-center gap-1 rounded-full bg-zinc-900 dark:bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-white dark:text-zinc-900"
                >
                  <Play className="h-3 w-3 fill-current" />
                  Play all
                </button>
                <button
                  type="button"
                  onClick={() => onPlayAll(genreTracks, true)}
                  className="inline-flex items-center gap-1 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                >
                  <Shuffle className="h-3 w-3" />
                  Shuffle
                </button>
              </div>
            )}
          </div>

          {genreLoading ? (
            <div className="flex justify-center py-10 text-zinc-400">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : (
            <div className="space-y-1">
              {genreTracks.map((t, idx) => (
                <DeezerTrackRow
                  key={t.deezerId}
                  index={idx + 1}
                  track={t}
                  isUnavailable={unavailableIds.has(t.deezerId)}
                  isResolving={resolvingId === t.deezerId}
                  onPrefetch={() => onPrefetchTrack(t)}
                  onPlay={() => onPlayTrack(t, genreTracks, idx)}
                  onSelectArtist={onSelectArtist}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Trending Artists */}
          {feed.trendingArtists.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                Trending Artists
              </h2>
              <div className="flex gap-3 overflow-x-auto pb-1">
                {feed.trendingArtists.map((artist) => (
                  <button
                    key={artist.id}
                    type="button"
                    onClick={() => onSelectArtist(artist.id)}
                    className="w-24 shrink-0 space-y-1.5 text-center group"
                  >
                    <div className="aspect-square overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-700/70 transition group-hover:scale-[1.03]">
                      {artist.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={artist.image}
                          alt={artist.name}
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
                      {artist.name}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* India Charts */}
          {feed.indiaChart.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                  India Top Charts
                </h2>
                <button
                  type="button"
                  onClick={() => onPlayAll(feed.indiaChart, false)}
                  className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                >
                  Play all
                </button>
              </div>
              <div className="flex gap-3 overflow-x-auto pb-1">
                {feed.indiaChart.map((t, idx) => {
                  const unavail = unavailableIds.has(t.deezerId);
                  return (
                    <button
                      key={t.deezerId}
                      type="button"
                      disabled={unavail}
                      onPointerDown={() => onPrefetchTrack(t)}
                      onClick={() => onPlayTrack(t, feed.indiaChart, idx)}
                      className={`w-32 shrink-0 space-y-1.5 text-left ${
                        unavail ? "opacity-50" : ""
                      }`}
                    >
                      <div className="relative aspect-square overflow-hidden rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-700/70">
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
                            <Music2 className="h-6 w-6" />
                          </div>
                        )}
                        {resolvingId === t.deezerId && (
                          <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                            <Loader2 className="h-5 w-5 animate-spin text-white" />
                          </div>
                        )}
                      </div>
                      <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {t.title}
                      </p>
                      <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                        {unavail ? "Not available" : t.artist}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Global Top 50 */}
          {feed.globalTop50.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                  Global Top 50
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPlayAll(feed.globalTop50, false)}
                    className="inline-flex items-center gap-1 rounded-full bg-zinc-900 dark:bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-white dark:text-zinc-900 hover:bg-zinc-800 dark:hover:bg-zinc-200"
                  >
                    <Play className="h-3 w-3 fill-current" />
                    Play all
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayAll(feed.globalTop50, true)}
                    className="inline-flex items-center gap-1 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700"
                  >
                    <Shuffle className="h-3 w-3" />
                    Shuffle
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                {feed.globalTop50.map((t, idx) => (
                  <DeezerTrackRow
                    key={t.deezerId}
                    index={idx + 1}
                    track={t}
                    isUnavailable={unavailableIds.has(t.deezerId)}
                    isResolving={resolvingId === t.deezerId}
                    onPrefetch={() => onPrefetchTrack(t)}
                    onPlay={() => onPlayTrack(t, feed.globalTop50, idx)}
                    onSelectArtist={onSelectArtist}
                  />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function DeezerTrackRow({
  index,
  track,
  isUnavailable,
  isResolving,
  onPrefetch,
  onPlay,
  onSelectArtist,
}: {
  index: number;
  track: DeezerTrack;
  isUnavailable: boolean;
  isResolving: boolean;
  onPrefetch: () => void;
  onPlay: () => void;
  onSelectArtist: (artistId: string) => void;
}) {
  return (
    <div
      onPointerDown={onPrefetch}
      className={`flex items-center gap-3 rounded-2xl px-2.5 py-2 transition ${
        isUnavailable
          ? "opacity-50"
          : "hover:bg-zinc-50 dark:hover:bg-zinc-900 active:bg-zinc-100 dark:active:bg-zinc-800"
      }`}
    >
      <span className="w-5 shrink-0 text-center text-xs font-semibold text-zinc-400 tabular-nums">
        {index}
      </span>

      <button
        type="button"
        disabled={isUnavailable}
        onClick={onPlay}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-700/70">
          {track.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={track.image}
              alt={track.title}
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
            {track.title}
          </p>
          <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
            {formatDuration(track.duration)}
          </p>
        </div>
      </button>

      {track.artistId ? (
        <button
          type="button"
          onClick={() => onSelectArtist(track.artistId)}
          className="max-w-[110px] truncate text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:underline"
        >
          {track.artist}
        </button>
      ) : (
        <span className="max-w-[110px] truncate text-xs text-zinc-500 dark:text-zinc-400">
          {track.artist}
        </span>
      )}

      {isResolving && (
        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-zinc-400" />
      )}
      {isUnavailable && (
        <span className="shrink-0 rounded-md bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
          Not available
        </span>
      )}
    </div>
  );
}
