/**
 * Bar heights (0..1) for a song's waveform. The shape is decorative: it comes from the song's id, so
 * a song always looks the same, not from its audio.
 */
export function waveformBars(id: string, count = 58): number[] {
  let seed = 2166136261;
  for (let i = 0; i < id.length; i++) {
    seed = Math.imul(seed ^ id.charCodeAt(i), 16777619) >>> 0;
  }
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const swell = 0.12 + random() * 0.12;
  const beat = 0.45 + random() * 0.35;
  const offset = random() * Math.PI * 2;
  return Array.from({ length: count }, (_, i) => {
    const shape = Math.abs(Math.sin(i * beat + offset) * Math.cos(i * swell + offset));
    return Math.min(1, 0.16 + shape * 0.68 + random() * 0.16);
  });
}
