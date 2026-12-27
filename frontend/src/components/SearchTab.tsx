"use client";

import { ArrowUpLeft, Play, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Cover } from "@/components/Cover";
import { CoverRow } from "@/components/CoverRow";
import type { DetailTarget } from "@/components/DetailView";
import { ICON_BUTTON, ScreenHeader, SectionTitle, TEXT_BUTTON } from "@/components/ScreenHeader";
import { TrackListSkeleton } from "@/components/Skeletons";
import { SongRow } from "@/components/SongRow";
import { useHomeFeed } from "@/hooks/useHomeFeed";
import { largeArtwork } from "@/lib/artwork-url";
import { LANGUAGES } from "@/lib/languages";
import {
  addRecentSearch,
  queryKey,
  readRecentSearches,
  saveRecentSearches,
  type RecentSearch,
} from "@/lib/recent-searches";
import { artistFromSongs, matchingAlbums, matchingArtist, uniqueSongs } from "@/lib/search-results";
import type { DiscoverAlbum, DiscoverArtist, Track } from "@/lib/types";

interface SearchTabProps {
  query: string;
  submittedQuery: string;
  suggestions: string[];
  searching: boolean;
  error: string | null;
  results: Track[];
  onQueryChange: (query: string) => void;
  onSearch: (query: string) => void;
  onClear: () => void;
  onOpen: (target: DetailTarget) => void;
  onOpenLanguage: (language: string) => void;
  onPlaySong: (track: Track) => void;
  onPlayAll: (tracks: Track[], index: number, shuffle?: boolean) => void;
}

const MOOD_COLORS = ["#2563a8", "#6d3fb0", "#b45309", "#a3195b", "#0f6b62", "#b3261e", "#4a5568", "#3b6b1f"];

export function SearchTab({
  query,
  submittedQuery,
  suggestions,
  searching,
  error,
  results,
  onQueryChange,
  onSearch,
  onClear,
  onOpen,
  onOpenLanguage,
  onPlaySong,
  onPlayAll,
}: SearchTabProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [recent, setRecent] = useState<RecentSearch[]>([]);
  useEffect(() => {
    // After mount: the server can't know this
    queueMicrotask(() => setRecent(readRecentSearches()));
  }, []);

  const remember = (entry: RecentSearch, replaces?: string) => {
    setRecent((list) => {
      const next = addRecentSearch(list, entry, replaces);
      saveRecentSearches(next);
      return next;
    });
  };
  const forget = (keep: (entry: RecentSearch) => boolean) => {
    setRecent((list) => {
      const next = list.filter(keep);
      saveRecentSearches(next);
      return next;
    });
  };

  const search = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    inputRef.current?.blur();
    onQueryChange(trimmed);
    onSearch(trimmed);
    remember({ key: queryKey(trimmed), title: trimmed, subtitle: "Search", target: { type: "query", query: trimmed } });
    window.scrollTo({ top: 0 });
  };

  const openArtist = (artist: DiscoverArtist) => {
    remember(
      { key: `artist:${artist.id}`, title: artist.name, subtitle: "Artist", image: artist.image, target: { type: "artist", id: artist.id } },
      queryKey(submittedQuery)
    );
    onOpen({ type: "artist", id: artist.id });
  };
  const openAlbum = (album: DiscoverAlbum) => {
    remember(
      { key: `album:${album.id}`, title: album.title, subtitle: `Album by ${album.subtitle}`, image: album.image, target: { type: "album", id: album.id } },
      queryKey(submittedQuery)
    );
    onOpen({ type: "album", id: album.id });
  };
  const playSong = (track: Track) => {
    remember(
      { key: `track:${track.id}`, title: track.title, subtitle: track.artist, image: track.image, target: { type: "track", track } },
      queryKey(submittedQuery)
    );
    onPlaySong(track);
  };
  const openRecent = (entry: RecentSearch) => {
    remember(entry);
    if (entry.target.type === "query") search(entry.target.query);
    else if (entry.target.type === "track") onPlaySong(entry.target.track);
    else onOpen(entry.target);
  };

  const typing = query.trim().length >= 2 && query.trim() !== submittedQuery;

  return (
    <div>
      {!submittedQuery && <ScreenHeader title="Search" />}
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          search(query);
        }}
        className={`sticky top-[calc(env(safe-area-inset-top)+0.5rem)] z-20 ${submittedQuery ? "" : "mt-5"}`}
      >
        <div className="flex h-14 items-center gap-3 rounded-[1.15rem] bg-zinc-200 pl-4 pr-1.5 shadow-[0_0_0_0.5rem_var(--background)] focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-foreground dark:bg-zinc-900">
          <Search className="h-6 w-6 shrink-0 text-zinc-500 dark:text-zinc-400" />
          <input
            ref={inputRef}
            id="search-input"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            aria-label="Search songs, artists and albums"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Songs, artists, albums"
            className="min-w-0 flex-1 bg-transparent text-[1.06rem] outline-none placeholder:text-zinc-500 dark:placeholder:text-zinc-400 [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                onClear();
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className={ICON_BUTTON}
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
      </form>

      {typing && suggestions.length > 0 ? (
        <ul className="-mx-2 mt-3">
          {suggestions.map((suggestion) => (
            <li key={suggestion}>
              <button
                type="button"
                onClick={() => search(suggestion)}
                className="flex min-h-12 w-full items-center gap-4 rounded-2xl px-4 text-left text-base hover:bg-zinc-100 active:bg-zinc-100 dark:hover:bg-zinc-900 dark:active:bg-zinc-900"
              >
                <Search className="h-5 w-5 shrink-0 text-zinc-500 dark:text-zinc-400" />
                <span className="min-w-0 flex-1 truncate">{suggestion}</span>
                <ArrowUpLeft className="h-5 w-5 shrink-0 text-zinc-500 dark:text-zinc-400" />
              </button>
            </li>
          ))}
        </ul>
      ) : submittedQuery ? (
        <SearchResults
          key={submittedQuery}
          query={submittedQuery}
          searching={searching}
          error={error}
          results={results}
          onRetry={() => onSearch(submittedQuery)}
          onOpenArtist={openArtist}
          onOpenAlbum={openAlbum}
          onPlaySong={playSong}
          onPlayAll={onPlayAll}
        />
      ) : (
        <div className="mt-7 space-y-8">
          {recent.length > 0 && (
            <section>
              <SectionTitle title="Recent">
                <button type="button" onClick={() => forget(() => false)} className={TEXT_BUTTON}>
                  Clear
                </button>
              </SectionTitle>
              <ul className="-mx-2">
                {recent.map((entry) => (
                  <li key={entry.key} className="flex items-center rounded-2xl pl-2 hover:bg-zinc-100 dark:hover:bg-zinc-900">
                    <button type="button" onClick={() => openRecent(entry)} className="flex min-w-0 flex-1 items-center gap-3 py-1.5 text-left">
                      <span
                        className={`flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden bg-zinc-200 dark:bg-zinc-800 ${
                          entry.target.type === "artist" ? "rounded-full" : "rounded-[0.8rem]"
                        }`}
                      >
                        {entry.target.type === "query" ? <Search className="h-5 w-5 text-zinc-500 dark:text-zinc-400" /> : <Cover src={entry.image} />}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-base font-semibold tracking-tight">{entry.title}</span>
                        <span className="block truncate text-sm text-zinc-500 dark:text-zinc-400">{entry.subtitle}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => forget((item) => item.key !== entry.key)}
                      aria-label={`Remove ${entry.title}`}
                      className={`${ICON_BUTTON} text-zinc-500 dark:text-zinc-400`}
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <Moods onOpen={onOpen} />
          <section>
            <SectionTitle title="Languages" />
            <div className="flex flex-wrap gap-2">
              {LANGUAGES.map((language) => (
                <button
                  key={language.id}
                  type="button"
                  onClick={() => onOpenLanguage(language.id)}
                  className="h-11 rounded-2xl bg-zinc-200/70 px-4 text-[0.94rem] font-medium transition active:scale-95 dark:bg-zinc-900"
                >
                  {language.label}
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function Moods({ onOpen }: { onOpen: (target: DetailTarget) => void }) {
  const { feed } = useHomeFeed();
  if (!feed?.categories.length) return null;
  const covers = [...feed.trendingAlbums, ...feed.trendingSongs].map((item) => item.image).filter(Boolean);
  return (
    <section>
      <SectionTitle title="What’s the mood?" />
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {feed.categories.map((mood, i) => (
          <button
            key={`${mood.id}:${mood.params}`}
            type="button"
            onClick={() => onOpen({ type: "mood", id: mood.id, params: mood.params, title: mood.name })}
            className="relative h-28 overflow-hidden rounded-[1.35rem] text-left text-white transition active:scale-[0.98]"
            style={{ backgroundColor: MOOD_COLORS[i % MOOD_COLORS.length] }}
          >
            {/* The cover in the tile's own colour */}
            <span className="absolute inset-0 opacity-55 mix-blend-luminosity grayscale">
              <Cover src={covers[i % Math.max(1, covers.length)]} />
            </span>
            <span className="absolute inset-0 bg-linear-to-t from-black/50 to-transparent to-60%" />
            <span className="absolute inset-x-4 bottom-3 truncate text-xl font-semibold tracking-tight">{mood.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

interface SearchResultsProps {
  query: string;
  searching: boolean;
  error: string | null;
  results: Track[];
  onRetry: () => void;
  onOpenArtist: (artist: DiscoverArtist) => void;
  onOpenAlbum: (album: DiscoverAlbum) => void;
  onPlaySong: (track: Track) => void;
  onPlayAll: (tracks: Track[], index: number, shuffle?: boolean) => void;
}

function SearchResults({
  query,
  searching,
  error,
  results,
  onRetry,
  onOpenArtist,
  onOpenAlbum,
  onPlaySong,
  onPlayAll,
}: SearchResultsProps) {
  const [top, setTop] = useState<{ artists: DiscoverArtist[]; albums: DiscoverAlbum[] } | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/music/search/top?q=${encodeURIComponent(query)}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : { artists: [], albums: [] }))
      .then(setTop)
      // Songs are what matters: without this the page just has no artist or albums
      .catch(() => setTop({ artists: [], albums: [] }));
    return () => controller.abort();
  }, [query]);

  const songs = useMemo(() => uniqueSongs(results), [results]);
  const artist = top ? matchingArtist(query, top.artists) : null;
  const fromSongs = useMemo(() => artistFromSongs(query, songs), [query, songs]);
  const card = artist ?? fromSongs;
  const albums = top ? matchingAlbums(query, artist, top.albums) : [];
  const artistSongs = card
    ? songs.filter((song) => song.artist.toLowerCase().includes(card.name.toLowerCase()))
    : [];

  if (searching) {
    return (
      <div className="mt-6" role="status">
        <span className="sr-only">Searching for {query}</span>
        <TrackListSkeleton count={7} />
      </div>
    );
  }
  if (error) {
    return (
      <div role="alert" className="space-y-4 py-20 text-center">
        <p className="text-lg font-semibold tracking-tight">{error}</p>
        <button type="button" onClick={onRetry} className="pulse-accent-btn h-12 rounded-2xl px-6 font-semibold">
          Try again
        </button>
      </div>
    );
  }
  if (songs.length === 0 && top && !artist && albums.length === 0) {
    return (
      <div role="status" className="space-y-1 py-20 text-center">
        <p className="text-balance text-lg font-semibold tracking-tight">Nothing found for &ldquo;{query}&rdquo;</p>
        <p className="text-base text-zinc-500 dark:text-zinc-400">Check the spelling, or try just the artist or song name.</p>
      </div>
    );
  }

  return (
    <div className="mt-5 space-y-7">
      {card && (
        <div className="relative h-52 overflow-hidden rounded-[1.65rem] bg-[#2a1f3d] text-white">
          <span className="absolute inset-y-0 right-0 w-3/5 [mask-image:linear-gradient(90deg,transparent,#000_60%)]">
            <Cover src={largeArtwork(card.image)} className="object-top" />
          </span>
          {artist && (
            <button type="button" onClick={() => onOpenArtist(artist)} aria-label={`Open ${artist.name}`} className="absolute inset-0" />
          )}
          <div className="pointer-events-none absolute bottom-4 left-4 right-24">
            <p className="text-sm font-medium text-white/85">Artist</p>
            <p className="line-clamp-2 text-balance text-[1.9rem] font-bold leading-[0.96] tracking-[-0.05em]">{card.name}</p>
            {artistSongs.length > 0 && (
              <button
                type="button"
                onClick={() => onPlayAll(artistSongs, 0)}
                className="pointer-events-auto mt-3.5 inline-flex h-11 items-center gap-2 rounded-full bg-white pl-4 pr-5 text-[0.94rem] font-semibold text-zinc-950 transition active:scale-95"
              >
                <Play className="h-[18px] w-[18px] fill-current" />
                Play
              </button>
            )}
          </div>
        </div>
      )}
      {songs.length > 0 && (
        <section>
          <SectionTitle title="Songs">
            {songs.length > 6 && (
              <button type="button" onClick={() => setShowAll((all) => !all)} className={TEXT_BUTTON}>
                {showAll ? "Show fewer" : `See all ${songs.length}`}
              </button>
            )}
          </SectionTitle>
          <div className="-mx-2">
            {songs.slice(0, showAll ? undefined : 6).map((track) => (
              <SongRow key={`${track.source}-${track.id}`} track={track} onPlay={() => onPlaySong(track)} />
            ))}
          </div>
        </section>
      )}
      {albums.length > 0 && (
        <section>
          <SectionTitle title="Albums" />
          <CoverRow
            items={albums.map((album) => ({
              key: album.id,
              title: album.title,
              subtitle: artist ? album.year : album.subtitle,
              image: album.image,
              onSelect: () => onOpenAlbum(album),
            }))}
          />
        </section>
      )}
    </div>
  );
}
