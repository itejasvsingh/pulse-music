"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { db } from "@/lib/db";
import type { DiscoverAlbum, DiscoverArtist, DiscoverHomeFeed, Track } from "@/lib/types";

interface HomeFeedState {
  feed: DiscoverHomeFeed | null;
  failed: boolean;
}

let version = 0;
const listeners = new Set<() => void>();

/** Goes up each time the user refreshes, so everything on screen loads again. */
export function useHomeVersion(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => version,
    () => 0
  );
}

let shared: DiscoverHomeFeed | null = null;
let loading: Promise<DiscoverHomeFeed> | null = null;

/** Past the copy the service worker keeps for opening quickly. */
const FRESH: RequestInit = { cache: "reload" };

function loadFeed(init?: RequestInit): Promise<DiscoverHomeFeed> {
  loading ??= fetch("/api/home", init)
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
    .then((feed: DiscoverHomeFeed) => {
      shared = feed;
      void db.homeCache.put({ key: "home-v7", data: feed, updatedAt: Date.now() }).catch(() => {});
      return feed;
    })
    .catch((error) => {
      loading = null;
      throw error;
    });
  return loading;
}

/** Charts, albums, artists and moods. Shared by Home, Search and the welcome screen, so it loads once. */
export function useHomeFeed(): HomeFeedState {
  const [state, setState] = useState<HomeFeedState>({ feed: shared, failed: false });
  const refreshes = useHomeVersion();
  useEffect(() => {
    let cancelled = false;
    // Yesterday's feed at once, then today's
    void db.homeCache
      .get("home-v7")
      .then((saved) => {
        if (!cancelled && saved?.data) setState((s) => (s.feed ? s : { ...s, feed: saved.data as DiscoverHomeFeed }));
      })
      .catch(() => {});
    loadFeed().then(
      (feed) => !cancelled && setState({ feed, failed: false }),
      () => !cancelled && setState((s) => ({ ...s, failed: true }))
    );
    return () => {
      cancelled = true;
    };
  }, [refreshes]);
  return state;
}

export interface Chart {
  tracks: Track[];
  albums: DiscoverAlbum[];
}

const charts = new Map<string, Promise<Chart>>();
const chartKey = (id: string) => `chart-v1:${id}`;

/** A Top 50: "all" for India, or a language. */
export function loadChart(id: string, init?: RequestInit): Promise<Chart> {
  let chart = charts.get(id);
  if (!chart) {
    chart = fetch(`/api/music/trending?tab=${encodeURIComponent(id)}`, init)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data: Partial<Chart>) => {
        const loaded = { tracks: data.tracks ?? [], albums: data.albums ?? [] };
        if (loaded.tracks.length > 0) {
          void db.homeCache.put({ key: chartKey(id), data: loaded, updatedAt: Date.now() }).catch(() => {});
        }
        return loaded;
      });
    charts.set(id, chart);
    chart.catch(() => charts.delete(id));
  }
  return chart;
}

export function useChart(id: string): { chart: Chart | null; failed: boolean } {
  const [state, setState] = useState<{ id: string; chart: Chart | null; failed: boolean }>({
    id,
    chart: null,
    failed: false,
  });
  const refreshes = useHomeVersion();
  useEffect(() => {
    let cancelled = false;
    // The last one at once, then today's
    void db.homeCache
      .get(chartKey(id))
      .then((saved) => {
        if (cancelled || !saved?.data) return;
        setState((s) => (s.id === id && s.chart ? s : { id, chart: saved.data as Chart, failed: false }));
      })
      .catch(() => {});
    loadChart(id).then(
      (chart) => !cancelled && setState({ id, chart, failed: false }),
      // A failed refresh leaves the chart that is already there
      () => !cancelled && setState((s) => (s.id === id && s.chart ? s : { id, chart: null, failed: true }))
    );
    return () => {
      cancelled = true;
    };
  }, [id, refreshes]);
  return state.id === id ? state : { chart: null, failed: false };
}

const popularArtists = new Map<string, Promise<DiscoverArtist[]>>();

function loadPopularArtists(id: string): Promise<DiscoverArtist[]> {
  let artists = popularArtists.get(id);
  if (!artists) {
    artists = fetch(`/api/home/popular-artists?tab=${encodeURIComponent(id)}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data: { artists: DiscoverArtist[] }) => data.artists);
    popularArtists.set(id, artists);
    artists.catch(() => popularArtists.delete(id));
  }
  return artists;
}

/** Artists in the charts for these languages, taking turns, or for India when there are none. */
export function usePopularArtists(languages: string[]): DiscoverArtist[] {
  const [artists, setArtists] = useState<DiscoverArtist[]>([]);
  const key = languages.join() || "all";
  const refreshes = useHomeVersion();
  useEffect(() => {
    let cancelled = false;
    void Promise.allSettled(key.split(",").map(loadPopularArtists)).then((results) => {
      if (cancelled) return;
      const lists = results.map((r) => (r.status === "fulfilled" ? r.value : []));
      const byId = new Map<string, DiscoverArtist>();
      for (let i = 0; i < Math.max(0, ...lists.map((l) => l.length)); i++) {
        for (const list of lists) if (list[i]) byId.set(list[i].id, list[i]);
      }
      if (byId.size > 0) setArtists([...byId.values()]);
    });
    return () => {
      cancelled = true;
    };
  }, [key, refreshes]);
  return artists;
}

/** Loads Home again. Rejects when the feed can't be reached; what was on screen stays. */
export async function refreshHome(): Promise<void> {
  const shown = [...charts.keys()];
  loading = null;
  charts.clear();
  popularArtists.clear();
  const feed = loadFeed(FRESH);
  const work = Promise.allSettled(shown.map((id) => loadChart(id, FRESH)));
  version += 1;
  listeners.forEach((listener) => listener());
  await feed;
  // A slow chart appears when it is ready, without holding up the rest
  await Promise.race([work, new Promise((resolve) => setTimeout(resolve, 6000))]);
}
