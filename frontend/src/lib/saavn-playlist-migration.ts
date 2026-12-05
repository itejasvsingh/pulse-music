import {
  isMatchingPhoneAccount,
  TARGET_SEED_PHONE_DIGITS,
} from "./account-seed.ts";
import { normalizeTrackText } from "./matcher.ts";
import type { Track } from "./types";

export interface MigratablePlaylistTrack extends Track {
  addedAt?: number;
  order?: number;
}

export interface MigratablePlaylist<T extends MigratablePlaylistTrack> {
  id: string;
  name: string;
  createdAt: number;
  tracks: T[];
}

export interface PlaylistTrackReplacement<T extends MigratablePlaylistTrack> {
  oldTrackId: string;
  track: T;
}

export interface MigratedPlaylist<T extends MigratablePlaylistTrack>
  extends MigratablePlaylist<T> {
  replacements: PlaylistTrackReplacement<T>[];
}

export interface SaavnMigrationProgress {
  searched: number;
  total: number;
}

type SaavnSearch = (query: string, limit: number) => Promise<Track[]>;
type Delay = (milliseconds: number) => Promise<void>;

const SEARCH_DELAY_MS = 350;
const GENERIC_ARTISTS = new Set([
  "unknown",
  "unknown artist",
  "youtube",
  "various artists",
]);

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function hasCleanArtistMatch(candidateArtist: string, targetArtist: string): boolean {
  const normalizedCandidate = normalizeTrackText(candidateArtist);
  const normalizedTarget = normalizeTrackText(targetArtist);
  if (GENERIC_ARTISTS.has(normalizedTarget)) return false;
  const candidateTokens = normalizedCandidate.split(" ").filter(Boolean);
  const targetTokens = normalizedTarget.split(" ").filter(Boolean);

  if (candidateTokens.length === 0 || targetTokens.length === 0) return false;
  if (normalizedCandidate.length === 0) return false;
  if (candidateTokens.length === 1 || targetTokens.length === 1) {
    return candidateTokens.length === targetTokens.length &&
      candidateTokens[0] === targetTokens[0];
  }

  const candidateSet = new Set(candidateTokens);
  const targetSet = new Set(targetTokens);
  const smaller = candidateSet.size <= targetSet.size ? candidateSet : targetSet;
  const larger = candidateSet.size <= targetSet.size ? targetSet : candidateSet;
  return [...smaller].every((token) => larger.has(token));
}

export function canMigrateSaavnPlaylistsForAccount(
  user: { email?: string | null; phoneNumber?: string | null } | null | undefined,
  profilePhone?: string | null
): boolean {
  return isMatchingPhoneAccount(user, TARGET_SEED_PHONE_DIGITS, profilePhone);
}

export function findConfidentSaavnMatch(
  original: Pick<Track, "title" | "artist" | "duration">,
  candidates: Track[]
): Track | null {
  const targetTitle = normalizeTrackText(original.title);
  if (!targetTitle) return null;

  const matches = candidates.filter((candidate) => {
    if (
      candidate.source !== "saavn" ||
      !candidate.id ||
      normalizeTrackText(candidate.title) !== targetTitle ||
      !hasCleanArtistMatch(candidate.artist, original.artist)
    ) {
      return false;
    }

    if (original.duration > 0 && candidate.duration > 0) {
      const maxDifference = Math.max(5, Math.round(original.duration * 0.03));
      if (Math.abs(candidate.duration - original.duration) > maxDifference) {
        return false;
      }
    }
    return true;
  });

  if (matches.length === 0) return null;
  return matches.reduce((best, candidate) => {
    if (original.duration <= 0) return best;
    if (best.duration <= 0) return candidate;
    return Math.abs(candidate.duration - original.duration) <
      Math.abs(best.duration - original.duration)
      ? candidate
      : best;
  });
}

export async function migratePlaylistsToSaavn<
  T extends MigratablePlaylistTrack,
>(
  playlists: Array<MigratablePlaylist<T>>,
  search: SaavnSearch,
  options: {
    delay?: Delay;
    onProgress?: (progress: SaavnMigrationProgress) => void;
  } = {}
): Promise<MigratedPlaylist<T>[]> {
  const searchDelay = options.delay ?? delay;
  const searchQueries = new Set<string>();
  for (const playlist of playlists) {
    for (const track of playlist.tracks) {
      if (track.source === "saavn") continue;
      const query = [
        normalizeTrackText(track.title),
        normalizeTrackText(track.artist),
      ]
        .filter(Boolean)
        .join(" ");
      if (query) searchQueries.add(query);
    }
  }

  const uniqueQueries = [...searchQueries];
  const candidatesByQuery = new Map<string, Track[]>();
  for (const [index, query] of uniqueQueries.entries()) {
    if (index > 0) await searchDelay(SEARCH_DELAY_MS);
    candidatesByQuery.set(query, await search(query, 6));
    options.onProgress?.({ searched: index + 1, total: uniqueQueries.length });
  }

  return playlists.map((playlist) => {
    const claimedIds = new Set(
      playlist.tracks
        .filter((track) => track.source === "saavn")
        .map((track) => track.id)
    );
    const replacements: PlaylistTrackReplacement<T>[] = [];
    const tracks = playlist.tracks.map((original) => {
      if (original.source === "saavn") return original;
      const query = [
        normalizeTrackText(original.title),
        normalizeTrackText(original.artist),
      ]
        .filter(Boolean)
        .join(" ");
      const match = findConfidentSaavnMatch(
        original,
        candidatesByQuery.get(query) ?? []
      );
      if (!match || claimedIds.has(match.id)) return original;

      claimedIds.add(match.id);
      const replacement = { ...original, ...match };
      replacements.push({ oldTrackId: original.id, track: replacement });
      return replacement;
    });

    return { ...playlist, tracks, replacements };
  });
}
