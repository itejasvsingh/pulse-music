import { normalizeTrackText } from "./matcher.ts";
import type { Track } from "./types.ts";

export const SPOTIFY_LIKED_PLAYLIST_KEY = "spotify_liked_12052026";
export const SPOTIFY_LIKED_SEED_SYNC_KEY = "spotify_liked_12052026_v6";
export const SPOTIFY_LIKED_PLAYLIST_TITLE = "Spotify Liked Songs";

const UI_CHROME_STRINGS = new Set([
  "play",
  "liked songs",
  "q what do you want to play?",
  "what do you want to play?",
]);

export const RAW_SPOTIFY_LIKED_QUERIES = [
  "BOMBSTEKK",
  "MONTAGEM ELA SOCA",
  "SENTA VAI",
  "So High",
  "Fight Back",
  "Tere Paas",
  "Odnogo (Slowed)",
  "Aarzu Asim Azhar",
  "Chattarvalle Devara Part 1",
  "Nishaniyan",
  "The Night We Met",
  "Chand Si Mehbooba Ho Meri",
  "No Escape",
  "Sahiba",
  "Sarinder Sartaaj",
  "Paro",
  "Admirin You Preston Pablo",
  "The Greatest",
  "HOPE",
  "Alag Asraan",
  "Obsessed",
  "Wake Me Up",
  "No Love",
  "Set Fire to the Rain",
  "YOASOBI",
  "Shinunoga E-Wa",
  "All The Things She Said",
  "Baarishein",
  "Living Life, In The Night",
  "Old Town Road",
  "Be Alright",
  "Numb Little Bug",
  "This Town",
  "last day on earth",
  "Chaard Baalyan",
  "Nainon Mein",
  "All Too Well",
  "This Could Be Us",
  "Thardi Hawa",
  "Kalle Kalle Chandigarh",
  "Gullen Goodiyan",
  "Maine Royaan",
  "Trampoline ZAYN",
  "Dooriyan",
  "White Town",
  "Blood Water",
  "Don't You Remember",
  "Feel So Close",
  "Take Me To Church",
  "Sweet Dreams (Are Made of This)",
  "Highway to",
  "Qismat Ki Hawa",
  "Back To Black",
  "Glitter & Gold",
  "Seven Nation Army",
  "Good Thing",
  "Cradles",
  "Play Date",
  "ORIGINAL BACKGROUND SCORE",
  "Par Chanias De",
  "3 Pag",
  "Tere Bina Na Guzira E",
  "O Shera-Teer Te",
  "The Weeknd Daft Punk",
  "Command Makima Rap",
  "What It is Block Boy Koda",
  "Blood Alucard Rap Rustage TOPHAM",
  "KLINK",
  "Celebrate Good",
  "Funkton America",
  "Cocaine SpedUp",
  "NASTY GIRL ON CAMERA",
  "supervillain",
  "YOASOBI nikeru",
  "Double",
  "MARCO",
  "Tonys Mayhem",
  "Cant Help Falling in Love",
  "Biggest Criminal In India",
  "137 Radhe Samay",
  "That's Haarikas",
  "MIDDLE",
  "Cristal MOET MORGENS",
  "Strawberries",
  "Pripo Sanela Sachin Jigar",
  "Clap Freestyle",
  "Maine Royaan Remix",
  "Nice To Meet",
  "Rolex Steve Aoki",
  "SHABD ZAYN",
  "abcdefu",
  "hot girl bummer",
  "Itz A Hustle",
  "Marn harryaa 2.0",
  "White Town Your Woman",
  "Doja Cat",
  "Beggin original version",
  "Radioactive",
  "I WANNA BE",
  "Sexy And I Know It",
  "Hairathe",
  "Wanna Know",
  "Highway to Hell",
  "Mystic",
  "No Rest for the Wicked",
  "Bella Ciao",
  "ENDENTE",
  "Singh Shastri",
  "Surboy",
  "Intro Dinfected",
  "Pratiks",
  "Come On",
  "215",
  "All The Things",
  "WRLDO",
  "God",
  "AOK",
  "WHOLE",
  "DRUGS",
  "Hearth",
  "Good",
  "Feeling",
  "Rebels",
  "Everything Sounds",
  "For the Record",
] as const;

export function normalizeLikedTrackQueries(
  queries: readonly string[]
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of queries) {
    const cleaned = raw.replace(/\s+/g, " ").trim();
    if (cleaned.length < 3) continue;
    const key = cleaned.toLowerCase();
    if (UI_CHROME_STRINGS.has(key)) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

export interface ExportifyTrackRow {
  title: string;
  artist: string;
  duration: number;
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((cell) => cell.trim().length > 0)) {
        rows.push(row);
      }
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.trim().length > 0)) {
      rows.push(row);
    }
  }
  return rows;
}

function parseDurationSeconds(raw: string, isMs: boolean): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  if (trimmed.includes(":")) {
    const parts = trimmed.split(":").map(Number);
    if (parts.length === 2 && parts.every((n) => Number.isFinite(n))) {
      return Math.max(0, Math.round(parts[0] * 60 + parts[1]));
    }
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return isMs ? Math.round(num / 1000) : Math.round(num);
}

export function parseExportifyCsv(csvText: string): ExportifyTrackRow[] {
  const rows = parseCsvRows(csvText.replace(/^\uFEFF/, ""));
  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const titleIdx = headers.findIndex((h) =>
    ["track name", "title", "song", "name"].includes(h)
  );
  const artistIdx = headers.findIndex((h) =>
    ["artist name(s)", "artist names", "artist", "artists"].includes(h)
  );
  const durationMsIdx = headers.findIndex((h) => h === "duration (ms)");
  const durationIdx =
    durationMsIdx >= 0
      ? durationMsIdx
      : headers.findIndex((h) => h === "duration");

  if (titleIdx < 0) return [];

  const seen = new Set<string>();
  const out: ExportifyTrackRow[] = [];

  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    const title = (cols[titleIdx] ?? "").trim();
    if (!title) continue;
    const rawArtist = artistIdx >= 0 ? (cols[artistIdx] ?? "").trim() : "";
    const artist = rawArtist.replace(/\s*;\s*/g, ", ") || "Unknown Artist";
    const duration =
      durationIdx >= 0
        ? parseDurationSeconds(cols[durationIdx] ?? "", durationMsIdx >= 0)
        : 0;
    const dedupKey = `${normalizeTrackText(title)}::${normalizeTrackText(artist)}`;
    if (dedupKey !== "::" && seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    out.push({ title, artist, duration });
  }

  return out;
}

export function deduplicateTracksByTitleArtist(tracks: Track[]): Track[] {
  const deduped: Track[] = [];
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  for (const track of tracks) {
    if (!track?.id || seenIds.has(track.id)) continue;
    const normTitle = normalizeTrackText(track.title);
    const normArtist = normalizeTrackText(track.artist);
    const titleArtistKey = normTitle ? `${normTitle}::${normArtist}` : "";
    if (titleArtistKey && seenKeys.has(titleArtistKey)) continue;
    seenIds.add(track.id);
    if (titleArtistKey) seenKeys.add(titleArtistKey);
    deduped.push(track);
  }
  return deduped;
}

export async function resolveTrackQueriesToYouTube(
  queries: readonly string[],
  searchFn: (query: string) => Promise<Track[]>,
  concurrency = 4
): Promise<Track[]> {
  const normalized = normalizeLikedTrackQueries(queries);
  const results = new Array<Track | null>(normalized.length).fill(null);
  let cursor = 0;

  async function worker() {
    while (cursor < normalized.length) {
      const idx = cursor++;
      const q = normalized[idx];
      try {
        const candidates = await searchFn(q);
        const yt = candidates.find((c) => c.source === "youtube" && Boolean(c.id));
        if (yt) {
          results[idx] = {
            id: yt.id,
            source: "youtube",
            title: yt.title,
            artist: yt.artist,
            album: yt.album || "YouTube Music",
            image: yt.image,
            duration: yt.duration || 0,
          };
        }
      } catch {
        // Skip failed track query cleanly without aborting the playlist import
      }
    }
  }

  const workerCount = Math.min(concurrency, Math.max(1, normalized.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const resolved = results.filter((track): track is Track => track !== null);
  return deduplicateTracksByTitleArtist(resolved);
}
