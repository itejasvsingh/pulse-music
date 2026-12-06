export const TARGET_SEED_PHONE_DIGITS = "8130595547";
export const PRIMARY_SEED_UID = "vzUTml8MJ0XX53ANCYqQl7C0dZD2";
export const PRIMARY_SEED_EMAILS = new Set([
  "phone_8130595547@phone.pulse.app",
  "tejasvsingh001@gmail.com",
]);
export const STARTER_PLAYLIST_NAME = "My Favorites";

export const SEEDED_PLAYLIST_DOC_IDS = [
  "spotify_7m28qlewqtdvwwj0t9qzrj",
  "spotify_3iakqbndvmvmxj5ppeoryy",
  "spotify_liked_12052026",
] as const;

const SEEDED_PLAYLIST_DOC_ID_SET = new Set<string>(SEEDED_PLAYLIST_DOC_IDS);

export function getNonTargetSeededPlaylistIdsToRemove(
  existingPlaylists: Array<{ id: string }>,
  isTargetAccount: boolean
): string[] {
  if (isTargetAccount) return [];
  return existingPlaylists
    .map((p) => p.id)
    .filter((id) => SEEDED_PLAYLIST_DOC_ID_SET.has(id));
}

export function filterOutRemovedTracks<T extends { id: string }>(
  tracks: T[],
  removedTrackIds: Set<string>
): T[] {
  if (removedTrackIds.size === 0) return tracks;
  return tracks.filter((t) => !removedTrackIds.has(t.id));
}

export function normalizePlaylistKey(rawKey: string): string {
  return rawKey
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function isMatchingPhoneAccount(
  user: { email?: string | null; phoneNumber?: string | null } | null | undefined,
  targetDigits = TARGET_SEED_PHONE_DIGITS,
  profilePhone?: string | null
): boolean {
  if (!user) return false;
  const target = targetDigits.replace(/\D/g, "");
  if (!target) return false;

  const syntheticMatch = /^phone_(\d+)@phone\.pulse\.app$/i.exec(
    user.email?.trim() || ""
  );
  const candidates = [
    syntheticMatch?.[1] || "",
    user.phoneNumber?.replace(/\D/g, "") || "",
    profilePhone?.replace(/\D/g, "") || "",
  ];

  return candidates.some(
    (digits) => Boolean(digits) && (digits === target || digits.endsWith(target))
  );
}

export function isPrimarySeedAccount(
  user:
    | { uid?: string | null; email?: string | null; phoneNumber?: string | null }
    | null
    | undefined,
  profilePhone?: string | null
): boolean {
  if (!user) return false;
  if (user.uid === PRIMARY_SEED_UID) return true;
  const email = user.email?.trim().toLowerCase() || "";
  if (email && PRIMARY_SEED_EMAILS.has(email)) return true;
  return isMatchingPhoneAccount(user, TARGET_SEED_PHONE_DIGITS, profilePhone);
}

export function findExistingCloudPlaylistId(
  existingPlaylists: Array<{ id: string; name: string }>,
  playlistKey: string,
  title: string
): string | null {
  const normalizedKey = normalizePlaylistKey(playlistKey);
  const normalizedTitle = title.trim().toLowerCase();

  for (const pl of existingPlaylists) {
    if (pl.id === normalizedKey) return pl.id;
    if (pl.name.trim().toLowerCase() === normalizedTitle) return pl.id;
  }
  return null;
}
