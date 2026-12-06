import type { ListeningStatsSummary, Track } from "./types";

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function loadImageCorsSafe(url: string): Promise<HTMLImageElement | null> {
  if (!url) return null;
  const proxied = url.startsWith("data:") || url.startsWith("blob:")
    ? url
    : `/api/music/image-proxy?url=${encodeURIComponent(url)}`;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = proxied;
  });
}

export async function renderLyricShareCard(params: {
  track: Track;
  lines: string[];
}): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unsupported");

  const grad = ctx.createLinearGradient(0, 0, 1080, 1350);
  grad.addColorStop(0, "#09090b");
  grad.addColorStop(0.55, "#0f172a");
  grad.addColorStop(1, "#083344");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1080, 1350);

  // Subtle glow
  const radial = ctx.createRadialGradient(840, 240, 20, 840, 240, 520);
  radial.addColorStop(0, "rgba(6, 182, 212, 0.25)");
  radial.addColorStop(1, "rgba(6, 182, 212, 0)");
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, 1080, 1350);

  // Artwork + Header
  const img = await loadImageCorsSafe(params.track.image);
  if (img) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(96, 110, 150, 150, 28);
    ctx.clip();
    ctx.drawImage(img, 96, 110, 150, 150);
    ctx.restore();
  }

  ctx.fillStyle = "#f4f4f5";
  ctx.font = "700 42px system-ui, -apple-system, sans-serif";
  ctx.fillText(params.track.title.slice(0, 32), 278, 175);

  ctx.fillStyle = "#a1a1aa";
  ctx.font = "500 30px system-ui, -apple-system, sans-serif";
  ctx.fillText(params.track.artist.slice(0, 38), 278, 224);

  // Lyric lines
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 54px system-ui, -apple-system, sans-serif";
  let y = 390;
  for (const rawLine of params.lines.slice(0, 4)) {
    const wrapped = wrapText(ctx, rawLine, 880);
    for (const w of wrapped) {
      if (y > 1120) break;
      ctx.fillText(w, 96, y);
      y += 76;
    }
    y += 22;
  }

  // Footer
  ctx.fillStyle = "#22d3ee";
  ctx.font = "700 32px system-ui, -apple-system, sans-serif";
  ctx.fillText("PULSE", 96, 1245);
  ctx.fillStyle = "#71717a";
  ctx.font = "500 26px system-ui, -apple-system, sans-serif";
  ctx.fillText("Synced Lyrics Card", 216, 1245);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Export failed"))),
      "image/png"
    );
  });
}

export async function renderStatsShareCard(
  stats: ListeningStatsSummary
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unsupported");

  const grad = ctx.createLinearGradient(0, 0, 1080, 1350);
  grad.addColorStop(0, "#09090b");
  grad.addColorStop(0.5, "#18181b");
  grad.addColorStop(1, "#0c4a6e");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1080, 1350);

  ctx.fillStyle = "#22d3ee";
  ctx.font = "700 34px system-ui, -apple-system, sans-serif";
  ctx.fillText(`PULSE · ${stats.monthKey}`, 96, 135);

  ctx.fillStyle = "#ffffff";
  ctx.font = "800 62px system-ui, -apple-system, sans-serif";
  ctx.fillText("Top Rotation", 96, 220);

  let y = 330;
  ctx.fillStyle = "#a1a1aa";
  ctx.font = "700 26px system-ui, -apple-system, sans-serif";
  ctx.fillText("TOP TRACKS THIS MONTH", 96, y);
  y += 58;

  for (const [idx, item] of stats.monthlyTopTracks.slice(0, 5).entries()) {
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 36px system-ui, -apple-system, sans-serif";
    ctx.fillText(`${idx + 1}. ${item.track.title.slice(0, 28)}`, 96, y);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "500 26px system-ui, -apple-system, sans-serif";
    ctx.fillText(
      `${item.track.artist.slice(0, 32)} · ${item.playCount} plays`,
      138,
      y + 38
    );
    y += 108;
  }

  y += 40;
  ctx.fillStyle = "#a1a1aa";
  ctx.font = "700 26px system-ui, -apple-system, sans-serif";
  ctx.fillText("TOP ARTISTS", 96, y);
  y += 56;

  for (const [idx, artist] of stats.monthlyTopArtists.slice(0, 3).entries()) {
    ctx.fillStyle = "#e4e4e7";
    ctx.font = "600 32px system-ui, -apple-system, sans-serif";
    ctx.fillText(
      `${idx + 1}. ${artist.artist.slice(0, 30)} (${artist.playCount})`,
      96,
      y
    );
    y += 56;
  }

  ctx.fillStyle = "#22d3ee";
  ctx.font = "700 30px system-ui, -apple-system, sans-serif";
  ctx.fillText("Generated with Pulse", 96, 1255);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Export failed"))),
      "image/png"
    );
  });
}
