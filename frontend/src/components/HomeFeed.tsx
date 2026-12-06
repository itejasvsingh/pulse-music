"use client";

import { Disc3, Flame, ListMusic, Music2, Play, Shuffle, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { TrackListSkeleton } from "@/components/Skeletons";
import { TrackRow } from "@/components/TrackRow";
import { db } from "@/lib/db";
import type {
  DiscoverAlbum,
  DiscoverHomeFeed,
  DiscoverPlaylist,
  ListeningStatsSummary,
  Track,
} from "@/lib/types";

interface HomeFeedProps {
  recentlyPlayed: Track[];
  listeningStats?: ListeningStatsSummary;
  onPlayRecent: (tracks: Track[], index: number) => void;
  onClearRecent: () => void;
  onSelectArtist: (artistId: string) => void;
  onSelectAlbum: (albumId: string) => void;
  onSelectPlaylist: (playlistId: string) => void;
  onPlayAll: (tracks: Track[], index: number, shuffle?: boolean) => void;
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
  onDownload: (track: Track) => void;
  onCancelDownload: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
}

type TrendingTab = "all" | "spotify" | "hindi" | "punjabi" | "tamil";

const TRENDING_TABS: Array<{ id: TrendingTab; label: string }> = [
  { id: "all", label: "Top 50 India" },
  { id: "spotify", label: "Spotify India" },
  { id: "hindi", label: "Hindi" },
  { id: "punjabi", label: "Punjabi" },
  { id: "tamil", label: "Tamil" },
];

export function HomeFeed({
  recentlyPlayed,
  listeningStats,
  onPlayRecent,
  onClearRecent,
  onSelectArtist,
  onSelectAlbum,
  onSelectPlaylist,
  onPlayAll,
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
  onDownload,
  onCancelDownload,
  onAddToPlaylist,
}: HomeFeedProps) {
  const [feed, setFeed] = useState<DiscoverHomeFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [offlineFallback, setOfflineFallback] = useState(false);
  const [statsWindow, setStatsWindow] = useState<"month" | "all">("month");
  const [trendingTab, setTrendingTab] = useState<TrendingTab>("all");
  const [trendingCache, setTrendingCache] = useState<
    Partial<
      Record<
        TrendingTab,
        { tracks: Track[]; albums?: DiscoverAlbum[]; sources: string[] }
      >
    >
  >({});
  const [trendingLoadingTab, setTrendingLoadingTab] =
    useState<TrendingTab | null>("all");

  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    null
  );
  const [selectedCategoryKey, setSelectedCategoryKey] = useState<string | null>(
    null
  );
  const [categoryTracks, setCategoryTracks] = useState<Track[]>([]);
  const [categoryAlbums, setCategoryAlbums] = useState<DiscoverAlbum[]>([]);
  const [categoryPlaylists, setCategoryPlaylists] = useState<
    DiscoverPlaylist[]
  >([]);
  const [categoryLoading, setCategoryLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (trendingCache[trendingTab]) {
      return;
    }

    async function loadTrending() {
      try {
        const res = await fetch(
          `/api/music/trending?tab=${encodeURIComponent(trendingTab)}`
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          tracks?: Track[];
          albums?: DiscoverAlbum[];
          sources?: string[];
        };
        if (!cancelled && Array.isArray(json.tracks)) {
          setTrendingCache((prev) => ({
            ...prev,
            [trendingTab]: {
              tracks: json.tracks ?? [],
              albums: Array.isArray(json.albums) ? json.albums : undefined,
              sources: Array.isArray(json.sources) ? json.sources : [],
            },
          }));
        }
      } catch {
        // Keep fallback trending tracks when offline
      } finally {
        if (!cancelled) setTrendingLoadingTab((curr) => (curr === trendingTab ? null : curr));
      }
    }

    void loadTrending();
    return () => {
      cancelled = true;
    };
  }, [trendingTab, trendingCache]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const cached = await db.homeCache.get("home-v7").catch(() => undefined);
      if (!cancelled && cached?.data) {
        setFeed(cached.data as DiscoverHomeFeed);
        setLoading(false);
      }

      try {
        const res = await fetch("/api/home");
        if (!res.ok) throw new Error("Home fetch failed");
        const data = (await res.json()) as DiscoverHomeFeed;
        if (cancelled) return;
        setFeed(data);
        setOfflineFallback(Boolean(data.stale));
        await db.homeCache
          .put({ key: "home-v7", data, updatedAt: Date.now() })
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

  const handleSelectCategory = async (
    categoryId: string | null,
    params?: string
  ) => {
    setSelectedCategoryId(categoryId);
    setSelectedCategoryKey(
      categoryId ? `${categoryId}:${params ?? ""}` : null
    );
    if (!categoryId) {
      setCategoryTracks([]);
      setCategoryAlbums([]);
      setCategoryPlaylists([]);
      return;
    }
    setCategoryLoading(true);
    try {
      const qs = new URLSearchParams({ id: categoryId });
      if (params) qs.set("params", params);
      const res = await fetch(`/api/home/genre?${qs.toString()}`);
      if (!res.ok) throw new Error("Failed");
      const data = (await res.json()) as {
        tracks?: Track[];
        albums?: DiscoverAlbum[];
        playlists?: DiscoverPlaylist[];
      };
      setCategoryTracks(data.tracks ?? []);
      setCategoryAlbums(data.albums ?? []);
      setCategoryPlaylists(data.playlists ?? []);
    } catch {
      setCategoryTracks([]);
      setCategoryAlbums([]);
      setCategoryPlaylists([]);
    } finally {
      setCategoryLoading(false);
    }
  };

  if (loading && !feed) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="flex gap-2 overflow-hidden">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-8 w-20 shrink-0 rounded-full bg-zinc-100 dark:bg-zinc-800"
            />
          ))}
        </div>
        <div className="flex gap-3 overflow-hidden">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-36 w-32 shrink-0 rounded-2xl bg-zinc-100 dark:bg-zinc-800"
            />
          ))}
        </div>
        <TrackListSkeleton count={6} />
      </div>
    );
  }

  if (!feed) {
    return (
      <div className="py-12 text-center space-y-2">
        <WifiOff className="mx-auto h-7 w-7 text-zinc-300 dark:text-zinc-600" />
        <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          Could not load live charts
        </p>
        <p className="text-xs text-zinc-400">
          Use the search bar above or play your Downloads offline.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-7 pb-4">
      {offlineFallback && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/60 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          Showing cached Discover feed.
        </div>
      )}

      {/* Recently Played */}
      {recentlyPlayed.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
              Recently Played
            </h2>
            <button
              type="button"
              onClick={onClearRecent}
              className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 transition hover:bg-zinc-200 dark:hover:bg-zinc-700 active:scale-95"
            >
              Clear
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
            {recentlyPlayed.map((t, idx) => (
              <button
                key={`${t.id}-${idx}`}
                type="button"
                onClick={() => onPlayRecent(recentlyPlayed, idx)}
                className="w-28 shrink-0 space-y-1.5 text-left group transition active:scale-95"
              >
                <div className="relative h-28 w-28 overflow-hidden rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-800 shadow-xs">
                  {t.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={t.image}
                      alt={t.title}
                      className="h-full w-full object-cover transition group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-400">
                      <Music2 className="h-6 w-6" />
                    </div>
                  )}
                </div>
                <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  {t.title}
                </p>
                <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                  {t.artist}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Auto-generated On Repeat */}
      {listeningStats && listeningStats.onRepeatTracks.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="inline-flex items-center gap-1.5 text-base font-bold text-zinc-900 dark:text-zinc-100">
              <Flame className="h-4 w-4 text-amber-500" />
              On Repeat
            </h2>
            <button
              type="button"
              onClick={() => onPlayAll(listeningStats.onRepeatTracks, 0)}
              className="pulse-accent-btn inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition active:scale-95"
            >
              <Play className="h-3 w-3 fill-current" />
              Play
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
            {listeningStats.onRepeatTracks.slice(0, 12).map((t, idx) => (
              <button
                key={`repeat-${t.id}`}
                type="button"
                onClick={() => onPlayAll(listeningStats.onRepeatTracks, idx)}
                className="w-28 shrink-0 space-y-1.5 text-left group transition active:scale-95"
              >
                <div className="relative h-28 w-28 overflow-hidden rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-800 shadow-xs">
                  {t.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={t.image}
                      alt={t.title}
                      className="h-full w-full object-cover transition group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-400">
                      <Music2 className="h-6 w-6" />
                    </div>
                  )}
                </div>
                <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  {t.title}
                </p>
                <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                  {t.artist}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Monthly & All-Time Top Tracks & Artists */}
      {listeningStats &&
        (listeningStats.allTimeTopTracks.length > 0 ||
          listeningStats.allTimeTopArtists.length > 0) && (
          <section className="space-y-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/70 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Top Listening
              </h2>
              <div className="flex items-center gap-1 rounded-full bg-zinc-200/70 dark:bg-zinc-800 p-0.5">
                <button
                  type="button"
                  onClick={() => setStatsWindow("month")}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    statsWindow === "month"
                      ? "bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 shadow-xs"
                      : "text-zinc-500 dark:text-zinc-400"
                  }`}
                >
                  This Month
                </button>
                <button
                  type="button"
                  onClick={() => setStatsWindow("all")}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    statsWindow === "all"
                      ? "bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 shadow-xs"
                      : "text-zinc-500 dark:text-zinc-400"
                  }`}
                >
                  All Time
                </button>
              </div>
            </div>
            {(() => {
              const topTracks =
                statsWindow === "month"
                  ? listeningStats.monthlyTopTracks
                  : listeningStats.allTimeTopTracks;
              const topArtists =
                statsWindow === "month"
                  ? listeningStats.monthlyTopArtists
                  : listeningStats.allTimeTopArtists;
              return (
                <div className="space-y-3">
                  {topArtists.length > 0 && (
                    <div className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5">
                      {topArtists.slice(0, 6).map((artistStat) => (
                        <div
                          key={artistStat.artist}
                          className="inline-flex shrink-0 items-center gap-2 rounded-full border border-zinc-200/70 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2.5 py-1 text-xs"
                        >
                          <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {artistStat.artist}
                          </span>
                          <span className="text-[10px] text-zinc-400">
                            {artistStat.playCount}×
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {topTracks.length > 0 && (
                    <div className="space-y-1">
                      {topTracks.slice(0, 5).map((item, idx) => (
                        <button
                          key={`stat-${item.track.id}`}
                          type="button"
                          onClick={() =>
                            onPlayAll(
                              topTracks.map((t) => t.track),
                              idx
                            )
                          }
                          className="flex w-full items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-left transition hover:bg-white dark:hover:bg-zinc-800"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="w-4 text-xs font-bold text-zinc-400">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                {item.track.title}
                              </p>
                              <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                                {item.track.artist}
                              </p>
                            </div>
                          </div>
                          <span className="shrink-0 text-[11px] font-medium text-zinc-400">
                            {item.playCount} plays
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </section>
        )}

      {/* Mood & Language Category Pills */}
      {feed.categories.length > 0 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
          <button
            type="button"
            onClick={() => handleSelectCategory(null)}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
              selectedCategoryId === null
                ? "pulse-accent-btn"
                : "bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700"
            }`}
          >
            All
          </button>
          {feed.categories.map((c) => {
            const cKey = `${c.id}:${c.params ?? ""}`;
            return (
              <button
                key={cKey}
                type="button"
                onClick={() => handleSelectCategory(c.id, c.params)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
                  selectedCategoryKey === cKey
                    ? "pulse-accent-btn"
                    : "bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700"
                }`}
              >
                {c.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Selected Category View */}
      {selectedCategoryId ? (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
              {feed.categories.find(
                (c) => `${c.id}:${c.params ?? ""}` === selectedCategoryKey
              )?.name || "Category"}{" "}
              Hits
            </h2>
            {categoryTracks.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onPlayAll(categoryTracks, 0, false)}
                  className="pulse-accent-btn inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition active:scale-95"
                >
                  <Play className="h-3 w-3 fill-current" />
                  Play all
                </button>
                <button
                  type="button"
                  onClick={() => onPlayAll(categoryTracks, 0, true)}
                  className="inline-flex items-center gap-1 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                >
                  <Shuffle className="h-3 w-3" />
                  Shuffle
                </button>
              </div>
            )}
          </div>

          {categoryLoading ? (
            <TrackListSkeleton count={7} />
          ) : (
            <>
              {categoryAlbums.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Albums
                  </h3>
                  <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
                    {categoryAlbums.map((alb) => (
                      <button
                        key={alb.id}
                        type="button"
                        onClick={() => onSelectAlbum(alb.id)}
                        className="w-28 shrink-0 space-y-1.5 text-left group transition active:scale-95"
                      >
                        <div className="h-28 w-28 overflow-hidden rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-800">
                          {alb.image ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={alb.image}
                              alt={alb.title}
                              className="h-full w-full object-cover transition group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-zinc-400">
                              <Disc3 className="h-6 w-6" />
                            </div>
                          )}
                        </div>
                        <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {alb.title}
                        </p>
                        <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                          {alb.subtitle}
                        </p>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {categoryPlaylists.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Playlists
                  </h3>
                  <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
                    {categoryPlaylists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => onSelectPlaylist(pl.id)}
                        className="w-28 shrink-0 space-y-1.5 text-left group transition active:scale-95"
                      >
                        <div className="h-28 w-28 overflow-hidden rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-800">
                          {pl.image ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={pl.image}
                              alt={pl.title}
                              className="h-full w-full object-cover transition group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-zinc-400">
                              <ListMusic className="h-6 w-6" />
                            </div>
                          )}
                        </div>
                        <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {pl.title}
                        </p>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              <div className="space-y-1">
                {categoryTracks.map((track, idx) => (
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
                    onPlay={() => onPlayAll(categoryTracks, idx, false)}
                    onPlayNext={onPlayNext}
                    onAddToQueue={onAddToQueue}
                    onToggleLike={onToggleLike}
                    onDownload={onDownload}
                    onCancelDownload={onCancelDownload}
                    onAddToPlaylist={onAddToPlaylist}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      ) : (
        <>
          {/* Top Charts & Playlists */}
          {feed.topCharts.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                Top Charts &amp; Playlists
              </h2>
              <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
                {feed.topCharts.map((chart) => (
                  <button
                    key={chart.id}
                    type="button"
                    onClick={() => onSelectPlaylist(chart.id)}
                    className="w-32 shrink-0 space-y-1.5 text-left group transition active:scale-95"
                  >
                    <div className="h-32 w-32 overflow-hidden rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-800 shadow-xs">
                      {chart.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={chart.image}
                          alt={chart.title}
                          className="h-full w-full object-cover transition group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-400">
                          <ListMusic className="h-8 w-8" />
                        </div>
                      )}
                    </div>
                    <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {chart.title}
                    </p>
                    <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                      {chart.songCount
                        ? `${chart.songCount} songs`
                        : chart.subtitle}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Trending Albums */}
          {(() => {
            const saavnAlbums = trendingCache.all?.albums ?? [];
            const combinedAlbums =
              saavnAlbums.length > 0
                ? [...saavnAlbums, ...feed.trendingAlbums]
                : feed.trendingAlbums;
            if (combinedAlbums.length === 0) return null;
            return (
              <section className="space-y-2.5">
                <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                  Trending Albums
                </h2>
                <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
                  {combinedAlbums.map((alb) => (
                    <button
                      key={alb.id}
                      type="button"
                      onClick={() => onSelectAlbum(alb.id)}
                      className="w-32 shrink-0 space-y-1.5 text-left group transition active:scale-95"
                    >
                      <div className="h-32 w-32 overflow-hidden rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-800 shadow-xs">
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
                      <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                        {alb.subtitle}
                      </p>
                    </button>
                  ))}
                </div>
              </section>
            );
          })()}

          {/* Trending Artists */}
          {feed.trendingArtists.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                Trending Artists
              </h2>
              <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
                {feed.trendingArtists.map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => onSelectArtist(art.id)}
                    className="flex w-20 shrink-0 flex-col items-center gap-1.5 text-center group transition active:scale-95"
                  >
                    <div className="h-16 w-16 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 shadow-xs">
                      {art.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={art.image}
                          alt={art.name}
                          className="h-full w-full object-cover transition group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-400">
                          <Music2 className="h-5 w-5" />
                        </div>
                      )}
                    </div>
                    <p className="w-full truncate text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                      {art.name}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Trending Now (Daily India & Regional Charts) */}
          {(() => {
            const tabEntry = trendingCache[trendingTab];
            const isTabLoading =
              trendingLoadingTab === trendingTab && !tabEntry;
            const activeTrendingTracks =
              tabEntry?.tracks ??
              (trendingTab === "all" ? feed.trendingSongs : []);
            const sourceSubtitle =
              trendingTab === "all"
                ? "Updated from Spotify, Apple Music & JioSaavn India charts"
                : trendingTab === "spotify"
                ? `Updated from ${tabEntry?.sources?.[0] || "Spotify India"} Top 50`
                : "Updated from JioSaavn India charts";

            if (
              !isTabLoading &&
              activeTrendingTracks.length === 0 &&
              feed.trendingSongs.length === 0
            ) {
              return null;
            }

            return (
              <section className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                      Trending Now
                    </h2>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {sourceSubtitle}
                    </p>
                  </div>
                  {activeTrendingTracks.length > 0 && (
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onPlayAll(activeTrendingTracks, 0, false)}
                        className="pulse-accent-btn inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition active:scale-95"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        Play all
                      </button>
                      <button
                        type="button"
                        onClick={() => onPlayAll(activeTrendingTracks, 0, true)}
                        className="inline-flex items-center gap-1 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                      >
                        <Shuffle className="h-3 w-3" />
                        Shuffle
                      </button>
                    </div>
                  )}
                </div>

                {/* Chart Filter Pills */}
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-0.5">
                  {TRENDING_TABS.map((pill) => {
                    const active = trendingTab === pill.id;
                    return (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => {
                          if (!trendingCache[pill.id]) {
                            setTrendingLoadingTab(pill.id);
                          }
                          setTrendingTab(pill.id);
                        }}
                        className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
                          active
                            ? "pulse-accent-btn shadow-xs"
                            : "bg-zinc-100 dark:bg-zinc-800/90 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700"
                        }`}
                      >
                        {pill.label}
                      </button>
                    );
                  })}
                </div>

                {isTabLoading && activeTrendingTracks.length === 0 ? (
                  <TrackListSkeleton count={8} />
                ) : (
                  <div className="space-y-1">
                    {activeTrendingTracks.map((track, idx) => (
                      <TrackRow
                        key={`${trendingTab}:${track.id}`}
                        track={track}
                        isActive={currentTrackId === track.id}
                        isPlaying={isPlaying}
                        isLiked={likedIdSet.has(track.id)}
                        isDownloaded={offlineIdSet.has(track.id)}
                        downloadProgress={downloadProgress[track.id]}
                        downloadStatus={downloadStatus[track.id]}
                        downloadError={downloadErrors[track.id]}
                        onPlay={() => onPlayAll(activeTrendingTracks, idx, false)}
                        onPlayNext={onPlayNext}
                        onAddToQueue={onAddToQueue}
                        onToggleLike={onToggleLike}
                        onDownload={onDownload}
                        onCancelDownload={onCancelDownload}
                        onAddToPlaylist={onAddToPlaylist}
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })()}
        </>
      )}
    </div>
  );
}
