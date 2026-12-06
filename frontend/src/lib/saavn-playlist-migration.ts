import { isPrimarySeedAccount } from "./account-seed.ts";
import { normalizeTrackText } from "./matcher.ts";
import { DEFAULT_SPOTIFY_PLAYLIST_IDS } from "./spotify-public.ts";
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

const SEARCH_BATCH_SIZE = 6;
const SEARCH_BATCH_DELAY_MS = 150;
const RETRY_BASE_DELAY_MS = 500;
const MAX_SEARCH_RETRIES = 3;
export const SAAVN_PLAYLIST_TARGET_LABELS = [
  "Gym",
  ...DEFAULT_SPOTIFY_PLAYLIST_IDS.map((id) => `Spotify ${id}`),
  "Spotify Liked Songs",
];
const TARGET_GYM_PLAYLIST_NAMES = new Set([
  "gym",
  "gym mix",
  "gym playlist",
]);
const TARGET_LIKED_PLAYLIST_IDS = new Set([
  "spotify_liked_12052026",
  "playlist_spotify_liked_12052026",
]);
const GENERIC_ARTISTS = new Set([
  "unknown",
  "unknown artist",
  "youtube",
  "various artists",
]);

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function normalizePlaylistName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function getSpotifyPlaylistId(cloudPlaylistId: string): string {
  return cloudPlaylistId
    .toLowerCase()
    .replace(/^playlist_/, "")
    .replace(/^spotify[_:]/, "");
}

export function selectTargetSaavnPlaylists<
  T extends MigratablePlaylistTrack,
>(playlists: Array<MigratablePlaylist<T>>): Array<MigratablePlaylist<T>> {
  return playlists.filter((playlist) => getTargetSaavnPlaylistLabel(playlist) !== null);
}

export function getTargetSaavnPlaylistLabel(
  playlist: Pick<MigratablePlaylist<Track>, "id" | "name">
): string | null {
  const normName = normalizePlaylistName(playlist.name);
  if (TARGET_GYM_PLAYLIST_NAMES.has(normName)) {
    return "Gym";
  }
  if (
    TARGET_LIKED_PLAYLIST_IDS.has(playlist.id.toLowerCase()) ||
    normName === "spotify liked songs"
  ) {
    return "Spotify Liked Songs";
  }
  const spotifyId = getSpotifyPlaylistId(playlist.id);
  const canonicalSpotifyId = DEFAULT_SPOTIFY_PLAYLIST_IDS.find(
    (id) => id.toLowerCase() === spotifyId
  );
  if (canonicalSpotifyId) return `Spotify ${canonicalSpotifyId}`;
  if (normName === "the one") return "The one";
  return null;
}

function stripParentheticalSuffixes(title: string): string {
  let baseTitle = title
    .split(/\s*\|\s*/)[0]
    .replace(/\s*-\s*(?:official|lyric|lyrics|audio|video|full\s+video|full\s+song).*$/i, "")
    .replace(/\s+\b(?:ft\.?|feat\.?|featuring)\b.*$/i, "")
    .trim();
  while (baseTitle) {
    const stripped = baseTitle
      .replace(/\s*(?:\([^()]*\)|\[[^[\]]*\])\s*$/, "")
      .trim();
    if (stripped === baseTitle) break;
    baseTitle = stripped;
  }
  return baseTitle;
}

function getTitleVariants(title: string): string[] {
  return [
    ...new Set(
      [title, stripParentheticalSuffixes(title)]
        .map(normalizeTrackText)
        .filter(Boolean)
    ),
  ];
}

function getPrimaryArtist(artist: string): string {
  const beforeFeature = artist.split(/\b(?:feat\.?|ft\.?|featuring)\b/i)[0];
  return beforeFeature
    .split(/\s*(?:,|;|&|\band\b)\s*/i)[0]
    .trim();
}

function getSaavnSearchQueries(
  track: Pick<Track, "title" | "artist">
): string[] {
  const artist = normalizeTrackText(getPrimaryArtist(track.artist));
  const titles = getTitleVariants(track.title);
  if (!artist || GENERIC_ARTISTS.has(artist)) return titles;
  return titles
    .map((title) => [title, artist].filter(Boolean).join(" "))
    .filter(Boolean);
}

function getTitleOnlyFallbackQuery(
  track: Pick<Track, "title" | "artist">
): string | null {
  const variants = getTitleVariants(track.title);
  const titleOnly = variants[variants.length - 1] || variants[0] || "";
  return titleOnly.length >= 3 ? titleOnly : null;
}

function splitArtistList(artist: string): string[] {
  return artist
    .replace(/\.{2,}$/g, "")
    .split(/\s*(?:,|;|&|\/|\b(?:feat\.?|ft\.?|featuring|and)\b)\s*/i)
    .map(normalizeTrackText)
    .filter((entry) => Boolean(entry) && !GENERIC_ARTISTS.has(entry));
}

function hasCleanArtistMatch(candidateArtist: string, targetArtist: string): boolean {
  const targetArtists = splitArtistList(targetArtist);
  const candidateArtists = splitArtistList(candidateArtist);
  if (targetArtists.length === 0 || candidateArtists.length === 0) return false;

  const allCandidateTokens = new Set(
    candidateArtists.flatMap((a) => a.split(" ").filter(Boolean))
  );
  const allTargetTokens = new Set(
    targetArtists.flatMap((a) => a.split(" ").filter(Boolean))
  );

  return (
    targetArtists.some((tArtist) => {
      const tokens = tArtist.split(" ").filter(Boolean);
      return tokens.length > 0 && tokens.every((tok) => allCandidateTokens.has(tok));
    }) ||
    candidateArtists.some((cArtist) => {
      const tokens = cArtist.split(" ").filter(Boolean);
      return tokens.length > 0 && tokens.every((tok) => allTargetTokens.has(tok));
    })
  );
}

function getHttpStatus(error: unknown): number | undefined {
  if (typeof error === "object" && error !== null && "status" in error) {
    const status = error.status;
    if (typeof status === "number") return status;
  }
  const message = error instanceof Error ? error.message : String(error);
  const statusMatch = message.match(/\b(?:HTTP\s*)?(\d{3})\b/i);
  return statusMatch?.[1] ? Number(statusMatch[1]) : undefined;
}

function isTransientSaavnSearchError(error: unknown): boolean {
  const status = getHttpStatus(error);
  if (status !== undefined) return status === 429 || status >= 500;
  const message = error instanceof Error ? error.message : String(error);
  return /rate.?limit|too many requests|timeout|temporar|network|fetch failed/i.test(
    message
  );
}

async function searchWithRetry(
  search: SaavnSearch,
  query: string,
  retryDelay: Delay
): Promise<Track[]> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await search(query, 6);
    } catch (error) {
      if (attempt >= MAX_SEARCH_RETRIES || !isTransientSaavnSearchError(error)) {
        throw error;
      }
      await retryDelay(
        Math.min(RETRY_BASE_DELAY_MS * 2 ** attempt, 4000)
      );
    }
  }
}

export function canMigrateSaavnPlaylistsForAccount(
  user:
    | { uid?: string | null; email?: string | null; phoneNumber?: string | null }
    | null
    | undefined,
  profilePhone?: string | null
): boolean {
  return isPrimarySeedAccount(user, profilePhone);
}

export function findConfidentSaavnMatch(
  original: Pick<Track, "title" | "artist" | "duration">,
  candidates: Track[]
): Track | null {
  const targetTitles = new Set(getTitleVariants(original.title));
  if (targetTitles.size === 0) return null;

  const matches = candidates.filter((candidate) => {
    if (
      candidate.source !== "saavn" ||
      !candidate.id ||
      !targetTitles.has(normalizeTrackText(candidate.title)) ||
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
  return pickClosestDurationMatch(original.duration, matches);
}

export function findLooserSaavnMatch(
  original: Pick<Track, "title" | "artist" | "duration">,
  candidates: Track[]
): Track | null {
  const targetVariants = getTitleVariants(original.title).filter(
    (v) => v.length >= 3
  );
  if (targetVariants.length === 0) return null;

  const matches = candidates.filter((candidate) => {
    if (candidate.source !== "saavn" || !candidate.id) return false;
    const candidateTitle = normalizeTrackText(candidate.title);
    if (candidateTitle.length < 3) return false;

    const titleContains = targetVariants.some(
      (target) =>
        candidateTitle.includes(target) || target.includes(candidateTitle)
    );
    if (!titleContains) return false;

    if (!hasCleanArtistMatch(candidate.artist, original.artist)) {
      return false;
    }

    if (original.duration > 0 && candidate.duration > 0) {
      if (Math.abs(candidate.duration - original.duration) > 10) {
        return false;
      }
    }
    return true;
  });

  if (matches.length === 0) return null;
  return pickClosestDurationMatch(original.duration, matches);
}

function pickClosestDurationMatch(
  targetDuration: number,
  matches: Track[]
): Track {
  return matches.reduce((best, candidate) => {
    if (targetDuration <= 0) return best;
    if (best.duration <= 0) return candidate;
    return Math.abs(candidate.duration - targetDuration) <
      Math.abs(best.duration - targetDuration)
      ? candidate
      : best;
  });
}

export function findExactTitleArtistSaavnMatch(
  original: Pick<Track, "title" | "artist" | "duration">,
  candidates: Track[]
): Track | null {
  const targetTitles = new Set(getTitleVariants(original.title));
  if (targetTitles.size === 0) return null;

  const matches = candidates.filter((candidate) => {
    if (candidate.source !== "saavn" || !candidate.id) return false;
    if (!hasCleanArtistMatch(candidate.artist, original.artist)) return false;
    return getTitleVariants(candidate.title).some((t) => targetTitles.has(t));
  });

  if (matches.length === 0) return null;
  return pickClosestDurationMatch(original.duration, matches);
}

export function findTitleOnlySaavnMatch(
  original: Pick<Track, "title" | "artist" | "duration">,
  candidates: Track[]
): Track | null {
  const targetVariants = getTitleVariants(original.title).filter(
    (v) => v.length >= 3
  );
  if (targetVariants.length === 0) return null;

  for (const candidate of candidates) {
    if (candidate.source !== "saavn" || !candidate.id) continue;
    const candVariants = getTitleVariants(candidate.title).filter(
      (v) => v.length >= 3
    );
    const exactMatch = candVariants.some((c) => targetVariants.includes(c));
    const closeMatch =
      exactMatch ||
      candVariants.some((c) =>
        targetVariants.some((t) => c.includes(t) || t.includes(c))
      );
    if (closeMatch) {
      return candidate;
    }
  }
  return null;
}

export function deduplicatePlaylistTracksPreferringSaavn<
  T extends MigratablePlaylistTrack,
>(tracks: T[]): T[] {
  const result: T[] = [];
  const seenIds = new Set<string>();
  for (const track of tracks) {
    if (!track.id || seenIds.has(track.id)) continue;
    seenIds.add(track.id);
    const normTitle = normalizeTrackText(track.title);
    const dupIdx = normTitle
      ? result.findIndex((existing) => {
          if (normalizeTrackText(existing.title) !== normTitle) return false;
          return (
            hasCleanArtistMatch(existing.artist, track.artist) ||
            normalizeTrackText(getPrimaryArtist(existing.artist)) ===
              normalizeTrackText(getPrimaryArtist(track.artist))
          );
        })
      : -1;
    if (dupIdx < 0) {
      result.push(track);
    } else if (result[dupIdx].source !== "saavn" && track.source === "saavn") {
      result[dupIdx] = track;
    }
  }
  return result.map((track, order) => ({
    ...track,
    order,
  }));
}

export function applySaavnReplacementsToLatestPlaylist<
  T extends MigratablePlaylistTrack,
>(
  latestPlaylist: MigratablePlaylist<T>,
  migratedPlaylist: MigratedPlaylist<T>
): MigratedPlaylist<T> {
  const replacementsById = new Map<string, T>();
  for (const replacement of migratedPlaylist.replacements) {
    replacementsById.set(replacement.oldTrackId, replacement.track);
  }
  const replacements: PlaylistTrackReplacement<T>[] = [];
  const tracks = latestPlaylist.tracks.map((latestTrack, order) => {
    const replacement = replacementsById.get(latestTrack.id);
    if (!replacement || latestTrack.source === "saavn") {
      return { ...latestTrack, order };
    }

    const track = {
      ...latestTrack,
      ...replacement,
      addedAt: latestTrack.addedAt,
      order,
    };
    replacements.push({ oldTrackId: latestTrack.id, track });
    return track;
  });

  return { ...latestPlaylist, tracks, replacements };
}

export async function migratePlaylistsToSaavn<
  T extends MigratablePlaylistTrack,
>(
  playlists: Array<MigratablePlaylist<T>>,
  search: SaavnSearch,
  options: {
    delay?: Delay;
    retryDelay?: Delay;
    onProgress?: (progress: SaavnMigrationProgress) => void;
    onSearchError?: (query: string, error: unknown) => void;
  } = {}
): Promise<MigratedPlaylist<T>[]> {
  const searchDelay = options.delay ?? delay;
  const retryDelay = options.retryDelay ?? delay;
  const searchQueries = new Set<string>();
  for (const playlist of playlists) {
    for (const track of playlist.tracks) {
      if (track.source === "saavn") continue;
      for (const query of getSaavnSearchQueries(track)) {
        searchQueries.add(query);
      }
    }
  }

  const uniqueQueries = [...searchQueries];
  const candidatesByQuery = new Map<string, Track[]>();
  const failedQueries = new Set<string>();
  let completedCount = 0;
  for (let offset = 0; offset < uniqueQueries.length; offset += SEARCH_BATCH_SIZE) {
    if (offset > 0) await searchDelay(SEARCH_BATCH_DELAY_MS);
    const batch = uniqueQueries.slice(offset, offset + SEARCH_BATCH_SIZE);
    await Promise.all(
      batch.map(async (query) => {
        try {
          candidatesByQuery.set(
            query,
            await searchWithRetry(search, query, retryDelay)
          );
        } catch (error) {
          if (!options.onSearchError) throw error;
          failedQueries.add(query);
          candidatesByQuery.set(query, []);
          options.onSearchError?.(query, error);
        } finally {
          completedCount += 1;
          options.onProgress?.({
            searched: completedCount,
            total: uniqueQueries.length,
          });
        }
      })
    );
  }

  // Title-only fallback for tracks whose artist+title query succeeded but yielded no match
  const fallbackQueries = new Set<string>();
  for (const playlist of playlists) {
    for (const original of playlist.tracks) {
      if (original.source === "saavn") continue;
      const primaryQueries = getSaavnSearchQueries(original);
      if (primaryQueries.some((q) => failedQueries.has(q))) continue;
      const primaryCandidates = primaryQueries.flatMap(
        (q) => candidatesByQuery.get(q) ?? []
      );
      const hasPrimaryMatch =
        findConfidentSaavnMatch(original, primaryCandidates) ||
        findLooserSaavnMatch(original, primaryCandidates) ||
        findExactTitleArtistSaavnMatch(original, primaryCandidates);
      if (hasPrimaryMatch) continue;
      const titleOnly = getTitleOnlyFallbackQuery(original);
      if (titleOnly && !candidatesByQuery.has(titleOnly)) {
        fallbackQueries.add(titleOnly);
      }
    }
  }
  const uniqueFallbackQueries = [...fallbackQueries];
  for (
    let offset = 0;
    offset < uniqueFallbackQueries.length;
    offset += SEARCH_BATCH_SIZE
  ) {
    if (offset > 0) await searchDelay(SEARCH_BATCH_DELAY_MS);
    const batch = uniqueFallbackQueries.slice(
      offset,
      offset + SEARCH_BATCH_SIZE
    );
    await Promise.all(
      batch.map(async (fallbackQuery) => {
        try {
          candidatesByQuery.set(
            fallbackQuery,
            await searchWithRetry(search, fallbackQuery, retryDelay)
          );
        } catch (error) {
          if (!options.onSearchError) throw error;
          candidatesByQuery.set(fallbackQuery, []);
          options.onSearchError?.(fallbackQuery, error);
        }
      })
    );
  }

  let strictMatchCount = 0;
  let looseMatchCount = 0;
  let exactTitleArtistMatchCount = 0;
  let titleOnlyMatchCount = 0;
  let unmatchedCount = 0;

  const migratedPlaylists = playlists.map((playlist) => {
    const isTheOne = normalizePlaylistName(playlist.name) === "the one";
    const claimedIds = new Set(
      playlist.tracks
        .filter((track) => track.source === "saavn")
        .map((track) => track.id)
    );
    const replacements: PlaylistTrackReplacement<T>[] = [];
    const tracks = playlist.tracks.map((original) => {
      if (original.source === "saavn") return original;
      const primaryQueries = getSaavnSearchQueries(original);
      const fallbackQuery = getTitleOnlyFallbackQuery(original);
      const primaryCandidates = primaryQueries.flatMap(
        (query) => candidatesByQuery.get(query) ?? []
      );
      const fallbackCandidates = fallbackQuery
        ? (candidatesByQuery.get(fallbackQuery) ?? [])
        : [];
      const candidates = [...primaryCandidates, ...fallbackCandidates];

      const strictMatch = findConfidentSaavnMatch(original, candidates);
      const looseMatch =
        !strictMatch || claimedIds.has(strictMatch.id)
          ? findLooserSaavnMatch(original, candidates)
          : null;
      const exactTitleArtistMatch =
        (!strictMatch || claimedIds.has(strictMatch.id)) &&
        (!looseMatch || claimedIds.has(looseMatch.id))
          ? findExactTitleArtistSaavnMatch(original, candidates)
          : null;
      const titleOnlyMatch =
        (!strictMatch || claimedIds.has(strictMatch.id)) &&
        (!looseMatch || claimedIds.has(looseMatch.id)) &&
        (!exactTitleArtistMatch || claimedIds.has(exactTitleArtistMatch.id))
          ? findTitleOnlySaavnMatch(
              original,
              fallbackCandidates.length > 0 ? fallbackCandidates : primaryCandidates
            )
          : null;

      const match =
        strictMatch && !claimedIds.has(strictMatch.id)
          ? strictMatch
          : looseMatch && !claimedIds.has(looseMatch.id)
            ? looseMatch
            : exactTitleArtistMatch && !claimedIds.has(exactTitleArtistMatch.id)
              ? exactTitleArtistMatch
              : titleOnlyMatch;

      const passName =
        match === strictMatch
          ? "Pass 1 (strict)"
          : match === looseMatch
            ? "Pass 2 (looser)"
            : match === exactTitleArtistMatch
              ? "Pass 3 (duration-agnostic)"
              : match === titleOnlyMatch
                ? "Pass 4 (title-only)"
                : "none";

      if (isTheOne) {
        const queriesTried = [
          ...primaryQueries,
          ...(fallbackQuery && !primaryQueries.includes(fallbackQuery)
            ? [fallbackQuery]
            : []),
        ];
        const topCandidate = candidates[0];
        const reason = !match
          ? candidates.length === 0
            ? "0 candidates returned"
            : "normalized title did not closely match"
          : claimedIds.has(match.id)
            ? "duplicate Saavn ID already claimed in playlist"
            : "matched";
        console.log(
          `[Pulse Saavn] ["${playlist.name}"] Track "${original.title}" (${original.artist}) | queries=${JSON.stringify(queriesTried)} | top=${
            topCandidate
              ? `"${topCandidate.title}" by "${topCandidate.artist}" (${topCandidate.duration}s)`
              : "none"
          } | result=${match && !claimedIds.has(match.id) ? `MATCHED ${match.id} via ${passName}` : `REJECTED (${reason})`}`
        );
      }

      if (!match || claimedIds.has(match.id)) {
        if (isTheOne) {
          console.log(
            `[Pulse Saavn] Track result: "${original.title}" (${original.artist}) stayed youtube (${
              !match ? "no confident match" : "duplicate Saavn ID"
            })`
          );
        }
        unmatchedCount += 1;
        return original;
      }

      if (match === strictMatch) {
        strictMatchCount += 1;
      } else if (match === looseMatch) {
        looseMatchCount += 1;
      } else if (match === exactTitleArtistMatch) {
        exactTitleArtistMatchCount += 1;
      } else {
        titleOnlyMatchCount += 1;
      }

      claimedIds.add(match.id);
      const replacement = {
        ...original,
        ...match,
        album: match.album || original.album,
        image: match.image || original.image,
        duration: match.duration || original.duration,
      };
      replacements.push({ oldTrackId: original.id, track: replacement });
      return replacement;
    });

    return {
      ...playlist,
      tracks,
      replacements,
    };
  });

  console.info(
    `[Saavn Migration] Pass 1 (strict): ${strictMatchCount} matched, Pass 2 (looser): ${looseMatchCount} matched, Pass 3 (duration-agnostic): ${exactTitleArtistMatchCount} matched, Pass 4 (title-only): ${titleOnlyMatchCount} matched, Unmatched: ${unmatchedCount}`
  );

  return migratedPlaylists;
}
