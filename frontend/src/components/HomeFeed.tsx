"use client";

import { Disc3, ListMusic, Music2, Play, Shuffle, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { TrackListSkeleton } from "@/components/Skeletons";
import { TrackRow } from "@/components/TrackRow";
import { useOfflineArtworkUrl } from "@/hooks/useOfflineArtwork";
import { db } from "@/lib/db";

function HomeCoverImage({
  src,
  alt,
  trackId,
  isDownloaded = false,
  fallbackIcon = "music",
  iconClassName = "h-6 w-6",
}: {
  src?: string;
  alt: string;
  trackId?: string;
  isDownloaded?: boolean;
  fallbackIcon?: "music" | "disc" | "list";
  iconClassName?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const offlineUrl = useOfflineArtworkUrl(
    trackId || "",
    src || "",
    Boolean(trackId && isDownloaded)
  );
  const resolvedSrc = offlineUrl || src || "";
  const showImage = Boolean(resolvedSrc) && failedSrc !== resolvedSrc;

  if (showImage) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={resolvedSrc}
        alt={alt}
        loading="lazy"
        decoding="async"
        onError={() => setFailedSrc(resolvedSrc)}
        className="h-full w-full object-cover transition group-hover:scale-105"
      />
    );
  }

  return (
    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-zinc-200/80 to-zinc-300/70 dark:from-zinc-800 dark:to-zinc-900 text-zinc-400 dark:text-zinc-500">
      {fallbackIcon === "disc" ? (
        <Disc3 className={iconClassName} />
      ) : fallbackIcon === "list" ? (
        <ListMusic className={iconClassName} />
      ) : (
        <Music2 className={iconClassName} />
      )}
    </div>
  );
}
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
  isOnline?: boolean;
  onOpenDownloads?: () => void;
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
  isOnline = true,
  onOpenDownloads,
}: HomeFeedProps) {
  const [feed, setFeed] = useState<DiscoverHomeFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [offlineFallback, setOfflineFallback] = useState(false);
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

  if (!isOnline) {
    const offlineRecent = recentlyPlayed.filter((t) => offlineIdSet.has(t.id));
    return (
      <div className="space-y-6 pb-4">
        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-200/80 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
              <WifiOff className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Offline Mode
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Live charts pause offline. Your downloaded songs are ready to play.
              </p>
            </div>
          </div>
          {onOpenDownloads && (
            <button
              type="button"
              onClick={onOpenDownloads}
              className="pulse-accent-btn shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition active:scale-95"
            >
              Downloads
            </button>
          )}
        </div>

        {offlineRecent.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
              Recently Played Offline
            </h2>
            <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
              {offlineRecent.map((t, idx) => (
                <button
                  key={`${t.id}-${idx}`}
                  type="button"
                  onClick={() => onPlayRecent(offlineRecent, idx)}
                  className="w-28 shrink-0 space-y-1.5 text-left group transition active:scale-95"
                >
                  <div className="relative h-28 w-28 overflow-hidden rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-800 shadow-xs">
                    <HomeCoverImage
                      src={t.image}
                      alt={t.title}
                      trackId={t.id}
                      isDownloaded={true}
                    />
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
      </div>
    );
  }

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
                  <HomeCoverImage
                    src={t.image}
                    alt={t.title}
                    trackId={t.id}
                    isDownloaded={offlineIdSet.has(t.id)}
                  />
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
                          <HomeCoverImage
                            src={alb.image}
                            alt={alb.title}
                            fallbackIcon="disc"
                          />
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
                          <HomeCoverImage
                            src={pl.image}
                            alt={pl.title}
                            fallbackIcon="list"
                          />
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
                      <HomeCoverImage
                        src={chart.image}
                        alt={chart.title}
                        fallbackIcon="list"
                        iconClassName="h-8 w-8"
                      />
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
                        <HomeCoverImage
                          src={alb.image}
                          alt={alb.title}
                          fallbackIcon="disc"
                          iconClassName="h-8 w-8"
                        />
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
                      <HomeCoverImage
                        src={art.image}
                        alt={art.name}
                        iconClassName="h-5 w-5"
                      />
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
