const colorCache = new Map<string, string | null>();

/**
 * Extracts a subtle dominant RGB color from track artwork using an offscreen
 * canvas. Cached per URL; returns null if CORS prevents pixel reads.
 */
export async function extractArtworkAccentColor(
  imageUrl: string
): Promise<string | null> {
  if (!imageUrl || typeof document === "undefined") return null;
  if (colorCache.has(imageUrl)) {
    return colorCache.get(imageUrl) ?? null;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const size = 16;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          colorCache.set(imageUrl, null);
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let count = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const weight = max - min > 24 ? 2 : 1;
          rSum += r * weight;
          gSum += g * weight;
          bSum += b * weight;
          count += weight;
        }

        if (count === 0) {
          colorCache.set(imageUrl, null);
          resolve(null);
          return;
        }

        const r = Math.round(rSum / count);
        const g = Math.round(gSum / count);
        const b = Math.round(bSum / count);
        const rgb = `rgb(${r}, ${g}, ${b})`;
        colorCache.set(imageUrl, rgb);
        resolve(rgb);
      } catch {
        colorCache.set(imageUrl, null);
        resolve(null);
      }
    };
    img.onerror = () => {
      colorCache.set(imageUrl, null);
      resolve(null);
    };
    img.src = imageUrl;
  });
}
