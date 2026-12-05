export const TARGET_SEED_PHONE_DIGITS = "8130595547";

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
