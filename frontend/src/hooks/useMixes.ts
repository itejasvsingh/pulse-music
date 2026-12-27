"use client";

import { useEffect, useRef, useState } from "react";
import { loadChart, useHomeVersion } from "@/hooks/useHomeFeed";
import { db } from "@/lib/db";
import { languageLabel } from "@/lib/languages";
import { buildMixes, mixSeeds, type Mix, type TastePreferences } from "@/lib/taste";
import type { DiscoverArtist, ListeningStatsSummary, Track } from "@/lib/types";

const CACHE_KEY = "mixes-v1";

export interface ForYou {
  mixes: Mix[];
  /** "Because you like …": songs similar to the ones by the favourite artist. */
  because: { artist: string; tracks: Track[] } | null;
}

interface CachedForYou extends ForYou {
  day: string;
  basis: string;
}

async function similarTo(track: Track): Promise<Track[]> {
  const params = new URLSearchParams({ id: track.id, source: track.source, title: track.title, artist: track.artist });
  const res = await fetch(`/api/music/related?${params}`);
  return res.ok ? ((await res.json()) as { tracks?: Track[] }).tracks ?? [] : [];
}

async function topSongs(artist: DiscoverArtist): Promise<Track[]> {
  const res = await fetch(`/api/home/artist?id=${encodeURIComponent(artist.id)}`);
  return res.ok ? ((await res.json()) as { topTracks?: Track[] }).topTracks ?? [] : [];
}

const settled = async <T,>(work: Promise<T[]>[]) =>
  (await Promise.allSettled(work)).map((r) => (r.status === "fulfilled" ? r.value : []));

interface UseMixesOptions {
  stats: ListeningStatsSummary;
  likes: Track[];
  recent: Track[];
  taste: TastePreferences | null;
  /** False until likes and history have been read, so nobody gets mixes for a stranger. */
  ready: boolean;
  isOnline: boolean;
}

/** Personal mixes, made once a day from listening history, or from the welcome choices before there is any. */
export function useMixes({ stats, likes, recent, taste, ready, isOnline }: UseMixesOptions): ForYou {
  const [forYou, setForYou] = useState<ForYou>({ mixes: [], because: null });
  const latest = useRef({ stats, likes, recent, taste });
  useEffect(() => {
    latest.current = { stats, likes, recent, taste };
  });

  // Rebuilt when there is something new to go on, not on every play
  const hasHistory = recent.length + likes.length > 0;
  const basis = `${hasHistory}|${taste?.languages.join() ?? ""}|${taste?.artists.map((a) => a.id).join() ?? ""}`;

  const refreshes = useHomeVersion();
  const builtFor = useRef(0);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const build = async () => {
      const day = new Date().toDateString();
      const saved = (await db.homeCache.get(CACHE_KEY).catch(() => undefined))?.data as CachedForYou | undefined;
      if (saved?.basis === basis && !cancelled) setForYou(saved);
      if (!isOnline || (saved?.day === day && saved.basis === basis && builtFor.current === refreshes)) return;

      const now = latest.current;
      let seeds = mixSeeds(now.stats, now.likes, now.recent);
      let similar = await settled(seeds.map(similarTo));
      const artists = now.taste?.artists.slice(0, 3) ?? [];
      if (seeds.length === 0 && artists.length > 0) {
        const songs = (await settled(artists.map(topSongs))).filter((list) => list.length > 0);
        seeds = songs.map((list) => list[0]);
        similar = songs.map((list) => list.slice(1));
      }
      const known = new Set([...now.likes, ...now.recent].map((t) => t.id));
      const mixes = buildMixes(seeds, similar, now.stats, known);

      const languages = now.taste?.languages.slice(0, 3) ?? [];
      const charts = await settled(languages.map((id) => loadChart(id).then((chart) => chart.tracks)));
      languages.forEach((id, i) => {
        if (charts[i].length < 5) return;
        mixes.push({ id: `chart-${id}`, title: `${languageLabel(id)} hits`, subtitle: "This week’s Top 50", tracks: charts[i] });
      });

      const because =
        seeds[0] && similar[0]?.length >= 4
          ? { artist: seeds[0].artist.split(",")[0].trim(), tracks: similar[0].slice(0, 12) }
          : null;
      if (mixes.length === 0) return;
      const next: CachedForYou = { mixes, because, day, basis };
      if (cancelled) return;
      builtFor.current = refreshes;
      setForYou(next);
      await db.homeCache.put({ key: CACHE_KEY, data: next, updatedAt: Date.now() }).catch(() => {});
    };
    build().catch((error: unknown) => console.warn("Building mixes failed", error));
    return () => {
      cancelled = true;
    };
  }, [ready, isOnline, basis, refreshes]);

  return forYou;
}
