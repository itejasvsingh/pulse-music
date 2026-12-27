"use client";

import { User, WifiOff } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Cover } from "@/components/Cover";
import { CoverRow } from "@/components/CoverRow";
import type { DetailTarget } from "@/components/DetailView";
import { ICON_BUTTON, ScreenHeader, SectionTitle, TEXT_BUTTON } from "@/components/ScreenHeader";
import { TrackListSkeleton } from "@/components/Skeletons";
import { SongRow } from "@/components/SongRow";
import { useChart, useHomeFeed, usePopularArtists } from "@/hooks/useHomeFeed";
import type { ForYou } from "@/hooks/useMixes";
import { languageLabel } from "@/lib/languages";
import type { Track } from "@/lib/types";

interface HomeTabProps {
  /** Null for someone who hasn't played anything yet. */
  hero: ReactNode | null;
  greeting: string;
  forYou: ForYou;
  languages: string[];
  recentlyPlayed: Track[];
  offlineIdSet: Set<string>;
  isOnline: boolean;
  installHint: ReactNode;
  onOpen: (target: DetailTarget) => void;
  onOpenDownloads: () => void;
  onOpenSettings: () => void;
  onPlayAll: (tracks: Track[], index: number, shuffle?: boolean) => void;
  onClearRecent: () => void;
}

const MIX_COLORS = ["#8c1c10", "#1c4a8c", "#5b3a9e", "#1f6650", "#99400d", "#7b1e4b"];

export function HomeTab({
  hero,
  greeting,
  forYou,
  languages,
  recentlyPlayed,
  offlineIdSet,
  isOnline,
  installHint,
  onOpen,
  onOpenDownloads,
  onOpenSettings,
  onPlayAll,
  onClearRecent,
}: HomeTabProps) {
  const recent = isOnline ? recentlyPlayed : recentlyPlayed.filter((t) => offlineIdSet.has(t.id));
  const songItems = (tracks: Track[]) =>
    tracks.map((track, index) => ({
      key: track.id,
      title: track.title,
      subtitle: track.artist,
      image: track.image,
      onSelect: () => onPlayAll(tracks, index),
    }));

  return (
    <div className="space-y-8">
      {hero ?? (
        <ScreenHeader title={greeting}>
          <button type="button" onClick={onOpenSettings} aria-label="Account and settings" className={ICON_BUTTON}>
            <User className="h-6 w-6" />
          </button>
        </ScreenHeader>
      )}
      {installHint}

      {!isOnline && (
        <section className="rounded-[1.5rem] bg-zinc-200/70 p-5 dark:bg-zinc-900">
          <p className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            <WifiOff className="h-5 w-5" />
            You&rsquo;re offline
          </p>
          <p className="mt-1 text-base text-zinc-600 dark:text-zinc-300">Your downloads still play. Everything else is back when you are.</p>
          <button type="button" onClick={onOpenDownloads} className="pulse-accent-btn mt-4 h-12 rounded-2xl px-6 font-semibold">
            Open downloads
          </button>
        </section>
      )}

      {isOnline && forYou.mixes.length > 0 && (
        <section>
          <SectionTitle title="Made for you" />
          <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4">
            {forYou.mixes.map((mix, i) => (
              <button
                key={mix.id}
                type="button"
                onClick={() => onOpen({ type: "songs", id: mix.id, title: mix.title, subtitle: mix.subtitle, tracks: mix.tracks })}
                className="flex w-[10.5rem] shrink-0 flex-col overflow-hidden rounded-[1.35rem] text-left text-white transition active:scale-[0.98]"
                style={{ backgroundColor: MIX_COLORS[i % MIX_COLORS.length] }}
              >
                <span className="block h-[10.5rem] w-full">
                  <Cover src={mix.tracks[mix.id === "new" ? 1 : 0]?.image} />
                </span>
                <span className="block w-full px-3.5 pb-4 pt-3">
                  <span className="block truncate text-lg font-semibold tracking-tight">{mix.title}</span>
                  <span className="mt-0.5 block truncate text-sm text-white/85">{mix.subtitle}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {isOnline && <TopSongs languages={languages} onOpen={onOpen} onPlayAll={onPlayAll} />}

      {isOnline && forYou.because && (
        <section>
          <SectionTitle title={`Because you like ${forYou.because.artist}`} />
          <CoverRow items={songItems(forYou.because.tracks)} />
        </section>
      )}

      {recent.length > 1 && (
        <section>
          <SectionTitle title="Recently played">
            <button type="button" onClick={onClearRecent} className={TEXT_BUTTON}>
              Clear
            </button>
          </SectionTitle>
          <CoverRow items={songItems(recent)} />
        </section>
      )}

      {isOnline && <Discover languages={languages} onOpen={onOpen} />}
    </div>
  );
}

function TopSongs({
  languages,
  onOpen,
  onPlayAll,
}: Pick<HomeTabProps, "languages" | "onOpen" | "onPlayAll">) {
  const [tab, setTab] = useState("all");
  const { chart, failed } = useChart(tab);
  const tabs = ["all", ...(languages.length > 0 ? languages : ["hindi", "punjabi", "english", "tamil"])];
  const title = tab === "all" ? "Top songs in India" : `Top songs in ${languageLabel(tab)}`;

  return (
    <section>
      <SectionTitle title={title}>
        {chart && chart.tracks.length > 5 && (
          <button
            type="button"
            onClick={() => onOpen({ type: "songs", id: `chart:${tab}`, title, subtitle: "Updated daily", tracks: chart.tracks, numbered: true })}
            className={TEXT_BUTTON}
          >
            See all {chart.tracks.length}
          </button>
        )}
      </SectionTitle>
      <div className="no-scrollbar -mx-4 mb-2 flex gap-2 overflow-x-auto px-4">
        {tabs.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={`h-11 shrink-0 rounded-2xl px-4 text-[0.94rem] font-medium transition active:scale-95 ${
              tab === id ? "pulse-accent-btn" : "bg-zinc-200/70 dark:bg-zinc-900"
            }`}
          >
            {id === "all" ? "India" : languageLabel(id)}
          </button>
        ))}
      </div>
      {chart ? (
        <div className="-mx-2">
          {chart.tracks.slice(0, 5).map((track, index) => (
            <SongRow key={track.id} track={track} rank={index + 1} onPlay={() => onPlayAll(chart.tracks, index)} />
          ))}
        </div>
      ) : failed ? (
        <p className="py-8 text-base text-zinc-500 dark:text-zinc-400">This chart couldn&rsquo;t be loaded. Try another one.</p>
      ) : (
        <TrackListSkeleton count={5} />
      )}
    </section>
  );
}

function Discover({ languages, onOpen }: Pick<HomeTabProps, "languages" | "onOpen">) {
  const artists = usePopularArtists(languages);
  const { feed, failed } = useHomeFeed();
  const { chart } = useChart("all");
  if (!feed) {
    return failed ? (
      <p className="py-8 text-center text-base text-zinc-500 dark:text-zinc-400">Charts and new albums couldn&rsquo;t be loaded.</p>
    ) : null;
  }
  const albums = [...(chart?.albums ?? []), ...feed.trendingAlbums];
  const seen = new Set<string>();
  return (
    <>
      {albums.length > 0 && (
        <section>
          <SectionTitle title="New and trending albums" />
          <CoverRow
            items={albums
              .filter((album) => !seen.has(album.id) && seen.add(album.id))
              .map((album) => ({
                key: album.id,
                title: album.title,
                subtitle: album.subtitle,
                image: album.image,
                onSelect: () => onOpen({ type: "album", id: album.id }),
              }))}
          />
        </section>
      )}
      {feed.topCharts.length > 0 && (
        <section>
          <SectionTitle title="Charts and playlists" />
          <CoverRow
            items={feed.topCharts.map((list) => ({
              key: list.id,
              title: list.title,
              subtitle: list.songCount ? `${list.songCount} songs` : list.subtitle,
              image: list.image,
              onSelect: () => onOpen({ type: "playlist", id: list.id }),
            }))}
          />
        </section>
      )}
      {artists.length > 0 && (
        <section>
          <SectionTitle title="Popular artists" />
          <CoverRow
            round
            items={artists.map((artist) => ({
              key: artist.id,
              title: artist.name,
              image: artist.image,
              onSelect: () => onOpen({ type: "artist", id: artist.id }),
            }))}
          />
        </section>
      )}
    </>
  );
}
