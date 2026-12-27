"use client";

import { ChevronLeft, Play, Shuffle } from "lucide-react";
import { useEffect, useState } from "react";
import { Cover } from "@/components/Cover";
import { CoverRow } from "@/components/CoverRow";
import { SectionTitle, TEXT_BUTTON } from "@/components/ScreenHeader";
import { TrackListSkeleton } from "@/components/Skeletons";
import { SongRow } from "@/components/SongRow";
import { largeArtwork } from "@/lib/artwork-url";
import type { DiscoverAlbum, DiscoverArtist, Track } from "@/lib/types";

interface ArtistViewProps {
  artistId: string;
  onBack: () => void;
  onSelectArtist: (artistId: string) => void;
  onSelectAlbum: (albumId: string) => void;
  onPlayAll: (tracks: Track[], index: number, shuffle?: boolean) => void;
}

interface ArtistDetail {
  artist: DiscoverArtist;
  topTracks: Track[];
  albums: DiscoverAlbum[];
  singles?: DiscoverAlbum[];
  relatedArtists: DiscoverArtist[];
}

export function ArtistView({ artistId, onBack, onSelectArtist, onSelectAlbum, onPlayAll }: ArtistViewProps) {
  const [detail, setDetail] = useState<ArtistDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/home/artist?id=${encodeURIComponent(artistId)}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data: ArtistDetail) => {
        if (!cancelled) setDetail(data);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [artistId, attempt]);

  const songs = detail?.topTracks ?? [];
  const albumItems = (albums: DiscoverAlbum[]) =>
    albums.map((album) => ({
      key: album.id,
      title: album.title,
      subtitle: album.year,
      image: album.image,
      onSelect: () => onSelectAlbum(album.id),
    }));

  return (
    <div>
      {/* Dark in both themes, like the player: the photo sets the mood */}
      <div className="relative -mx-4 -mt-[var(--screen-top)] h-[23rem] overflow-hidden rounded-b-[2rem] bg-[#14121f] text-white sm:mx-0 sm:rounded-[2rem]">
        {detail?.artist.image && (
          <div className="absolute inset-0 [mask-image:linear-gradient(#000_45%,transparent)]">
            <Cover src={largeArtwork(detail.artist.image)} className="object-top" />
          </div>
        )}
        <div className="absolute inset-0 bg-linear-to-b from-[#14121f]/70 via-transparent via-30% to-[#14121f]/80" />
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="absolute left-2 top-[var(--screen-top)] flex h-11 w-11 items-center justify-center rounded-full"
        >
          <ChevronLeft className="h-7 w-7" />
        </button>
        <div className="absolute inset-x-5 bottom-5">
          <h1 className="line-clamp-2 text-balance text-[2.3rem] font-bold leading-[0.96] tracking-[-0.05em]">
            {detail?.artist.name}
          </h1>
          {songs.length > 0 && (
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => onPlayAll(songs, 0, false)}
                className="flex h-[3.25rem] flex-1 items-center justify-center gap-2 rounded-[1.65rem] bg-white font-semibold text-zinc-950 transition active:scale-[0.98]"
              >
                <Play className="h-5 w-5 fill-current" />
                Play
              </button>
              <button
                type="button"
                onClick={() => onPlayAll(songs, 0, true)}
                className="flex h-[3.25rem] flex-1 items-center justify-center gap-2 rounded-[1.65rem] bg-white/20 font-semibold transition active:scale-[0.98]"
              >
                <Shuffle className="h-5 w-5" />
                Shuffle
              </button>
            </div>
          )}
        </div>
      </div>

      {failed ? (
        <div className="space-y-4 py-16 text-center">
          <p className="text-lg font-semibold tracking-tight">This artist couldn&rsquo;t be loaded</p>
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
            className="pulse-accent-btn h-12 rounded-2xl px-6 font-semibold"
          >
            Try again
          </button>
        </div>
      ) : !detail ? (
        <div className="mt-6">
          <TrackListSkeleton count={6} />
        </div>
      ) : (
        <div className="mt-6 space-y-7">
          {songs.length > 0 && (
            <section>
              <SectionTitle title="Top songs">
                {songs.length > 5 && (
                  <button type="button" onClick={() => setShowAll((all) => !all)} className={TEXT_BUTTON}>
                    {showAll ? "Show fewer" : `See all ${songs.length}`}
                  </button>
                )}
              </SectionTitle>
              <div className="-mx-2">
                {songs.slice(0, showAll ? undefined : 5).map((track, index) => (
                  <SongRow key={track.id} track={track} onPlay={() => onPlayAll(songs, index, false)} />
                ))}
              </div>
            </section>
          )}
          {detail.albums.length > 0 && (
            <section>
              <SectionTitle title="Albums" />
              <CoverRow items={albumItems(detail.albums)} />
            </section>
          )}
          {(detail.singles?.length ?? 0) > 0 && (
            <section>
              <SectionTitle title="Singles and EPs" />
              <CoverRow items={albumItems(detail.singles ?? [])} />
            </section>
          )}
          {detail.relatedArtists.length > 0 && (
            <section>
              <SectionTitle title="Similar artists" />
              <CoverRow
                round
                items={detail.relatedArtists.map((artist) => ({
                  key: artist.id,
                  title: artist.name,
                  image: artist.image,
                  onSelect: () => onSelectArtist(artist.id),
                }))}
              />
            </section>
          )}
        </div>
      )}
    </div>
  );
}
