import net from "node:net";

export interface RapidApiResolvedAudio {
  url: string;
  headers?: Record<string, string>;
  mimeType?: string;
}

interface RapidApiProviderConfig {
  name: string;
  apiKey: string;
  host: string;
  endpoint: string;
  method: "GET" | "POST";
  param: string;
  extra: Record<string, string>;
}

const RAPIDAPI_CACHE_TTL_MS = 2 * 60 * 60 * 1000;
const RAPIDAPI_CACHE_MAX_ENTRIES = 500;
const COOLDOWN_429_MS = 60 * 60 * 1000; // 60 minutes
const COOLDOWN_TRANSIENT_MS = 5 * 60 * 1000; // 5 minutes for 403/502/503/504
// Waits between retries while a provider is still converting an uncached track.
// Each retry spends one API request, so back off instead of polling quickly.
const PROCESSING_RETRY_DELAYS_MS = [1000, 2000, 3000, 4000];
const PROGRESS_POLL_INTERVAL_MS = 550;
const PROGRESS_POLL_MAX_ATTEMPTS = 20;
const PROGRESS_POLL_MAX_MS = 10_000;

const rapidApiCache = new Map<
  string,
  { result: RapidApiResolvedAudio; expiresAt: number }
>();
const inflightRapidApi = new Map<
  string,
  Promise<RapidApiResolvedAudio | null>
>();
const providerCooldownUntil = new Map<string, number>();

function getCachedRapidApi(videoId: string): RapidApiResolvedAudio | null {
  const entry = rapidApiCache.get(videoId);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    rapidApiCache.delete(videoId);
    return null;
  }
  return entry.result;
}

function setCachedRapidApi(
  videoId: string,
  result: RapidApiResolvedAudio
): void {
  const now = Date.now();
  for (const [k, v] of rapidApiCache) {
    if (now >= v.expiresAt) rapidApiCache.delete(k);
  }
  if (rapidApiCache.size >= RAPIDAPI_CACHE_MAX_ENTRIES) {
    const oldestKey = rapidApiCache.keys().next().value;
    if (oldestKey !== undefined) {
      rapidApiCache.delete(oldestKey);
    }
  }
  rapidApiCache.set(videoId, {
    result,
    expiresAt: now + RAPIDAPI_CACHE_TTL_MS,
  });
}

export function clearRapidApiCache(videoId?: string): void {
  if (videoId) {
    rapidApiCache.delete(videoId);
  } else {
    rapidApiCache.clear();
  }
}

export function clearRapidApiCooldowns(): void {
  providerCooldownUntil.clear();
}

function parseExtraParams(raw?: string): Record<string, string> {
  const trimmed = raw?.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (v !== undefined && v !== null) {
          out[k] = String(v);
        }
      }
      return out;
    } catch {
      return {};
    }
  }
  const params = new URLSearchParams(trimmed.startsWith("?") ? trimmed.slice(1) : trimmed);
  const out: Record<string, string> = {};
  for (const [k, v] of params.entries()) {
    out[k] = v;
  }
  return out;
}

function getConfiguredProviders(): RapidApiProviderConfig[] {
  const defaultKey = process.env.RAPIDAPI_KEY?.trim() ?? "";
  const providers: RapidApiProviderConfig[] = [];

  const prefixes = ["RAPIDAPI_YT", "RAPIDAPI_YT_2", "RAPIDAPI_YT_3", "RAPIDAPI_YT_4", "RAPIDAPI_YT_5"];
  for (const prefix of prefixes) {
    const host = process.env[`${prefix}_HOST`]?.trim();
    const endpoint = process.env[`${prefix}_ENDPOINT`]?.trim();
    const apiKey = process.env[`${prefix}_KEY`]?.trim() || defaultKey;
    if (!host || !endpoint || !apiKey) continue;

    const method =
      process.env[`${prefix}_METHOD`]?.trim().toUpperCase() === "POST"
        ? "POST"
        : "GET";
    const param = process.env[`${prefix}_PARAM`]?.trim() || "url";
    const extra = parseExtraParams(process.env[`${prefix}_EXTRA`]);

    providers.push({
      name: prefix,
      apiKey,
      host,
      endpoint,
      method,
      param,
      extra,
    });
  }

  return providers.sort((a, b) => {
    const rank = (host: string): number => {
      const h = host.toLowerCase();
      if (h.includes("youtube-mp36")) return 0;
      if (h.includes("youtube-download-info-api")) return 1;
      return 2;
    };
    return rank(a.host) - rank(b.host);
  });
}

export function isRapidApiConfigured(): boolean {
  return getConfiguredProviders().length > 0;
}

function buildTargetUrl(host: string, endpoint: string): string {
  const trimmed = endpoint.trim();
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed;
  }
  const normalizedPath = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return `https://${host}${normalizedPath}`;
}

function sanitizeHeaders(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "string" && v.length > 0) {
      out[k] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function parseBitrateValue(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw < 2000 ? raw * 1000 : raw;
  }
  if (typeof raw === "string") {
    const num = Number.parseFloat(raw.replace(/[^\d.]/g, ""));
    if (Number.isFinite(num) && num > 0) {
      return raw.toLowerCase().includes("k") || num < 2000 ? num * 1000 : num;
    }
  }
  return 0;
}

function pickBestAudioFormat(
  containers: Array<Record<string, unknown> | undefined>
): RapidApiResolvedAudio | null {
  const arrayKeys = [
    "audioFormats",
    "audio_formats",
    "audios",
    "audio",
    "adaptiveFormats",
    "adaptive_formats",
    "formats",
    "streams",
    "links",
  ];

  let best: { score: number; audio: RapidApiResolvedAudio } | null = null;

  for (const container of containers) {
    if (!container) continue;
    for (const key of arrayKeys) {
      const list = container[key];
      if (!Array.isArray(list)) continue;

      for (const entry of list) {
        if (!entry || typeof entry !== "object") continue;
        const item = entry as Record<string, unknown>;
        const rawUrl =
          item.url ?? item.download_url ?? item.downloadUrl ?? item.link ?? item.src;
        if (typeof rawUrl !== "string" || !rawUrl.startsWith("http")) continue;

        const mimeRaw =
          (typeof item.mimeType === "string" && item.mimeType) ||
          (typeof item.mime_type === "string" && item.mime_type) ||
          (typeof item.type === "string" && item.type) ||
          "";
        const mimeLower = mimeRaw.toLowerCase();
        const extLower = String(item.ext ?? item.format ?? "").toLowerCase();

        const isVideoMime = mimeLower.startsWith("video/");
        const hasAudioFlag = item.hasAudio === true || item.audioOnly === true;
        const explicitNoAudio = item.hasAudio === false || item.audioQuality === null;
        const isAudioOnly =
          mimeLower.startsWith("audio/") ||
          item.audioOnly === true ||
          extLower === "m4a" ||
          extLower === "mp3" ||
          extLower === "aac" ||
          extLower === "opus" ||
          extLower === "webm" ||
          (key.toLowerCase().includes("audio") && !isVideoMime);

        // Skip video-only streams
        if (isVideoMime && (explicitNoAudio || (!hasAudioFlag && !item.audioBitrate))) {
          continue;
        }
        // Only allow muxed video if it explicitly has audio and no audio-only exists
        if (isVideoMime && !isAudioOnly) {
          continue;
        }

        const bitrate = Math.max(
          parseBitrateValue(item.audioBitrate),
          parseBitrateValue(item.bitrate),
          parseBitrateValue(item.averageBitrate),
          parseBitrateValue(item.abr),
          parseBitrateValue(item.kbps),
          parseBitrateValue(item.qualityLabel),
          parseBitrateValue(item.quality)
        );

        let score = bitrate;
        if (isAudioOnly) score += 10_000_000;
        // Prefer iOS-native m4a/mp3 over webm/opus at comparable bitrates
        if (
          mimeLower.includes("mp4") ||
          mimeLower.includes("mpeg") ||
          extLower === "m4a" ||
          extLower === "mp3"
        ) {
          score += 50_000;
        }

        const mimeType =
          (mimeRaw ? mimeRaw.split(";")[0]?.trim() : undefined) ||
          (extLower === "m4a" || rawUrl.toLowerCase().includes(".m4a")
            ? "audio/mp4"
            : extLower === "mp3" || rawUrl.toLowerCase().includes(".mp3")
            ? "audio/mpeg"
            : undefined);

        const headers = sanitizeHeaders(item.headers);
        if (!best || score > best.score) {
          best = {
            score,
            audio: { url: rawUrl, headers, mimeType },
          };
        }
      }
    }
  }

  return best ? best.audio : null;
}

function extractUrlAndHeaders(
  data: Record<string, unknown>,
  extraHint?: Record<string, string>
): RapidApiResolvedAudio | null {
  const nestedData =
    data.data && typeof data.data === "object"
      ? (data.data as Record<string, unknown>)
      : undefined;
  const nestedDownload =
    nestedData?.download && typeof nestedData.download === "object"
      ? (nestedData.download as Record<string, unknown>)
      : undefined;
  const nestedResult =
    data.result && typeof data.result === "object"
      ? (data.result as Record<string, unknown>)
      : undefined;

  const bestAudio = pickBestAudioFormat([data, nestedData, nestedResult]);
  if (bestAudio) {
    return bestAudio;
  }

  const candidates = [
    data.download_url,
    data.downloadUrl,
    data.link,
    data.url,
    nestedDownload?.url,
    nestedData?.download_url,
    nestedData?.link,
    nestedResult?.downloadUrl,
  ];

  const foundUrl = candidates.find(
    (c): c is string => typeof c === "string" && c.startsWith("http")
  );
  if (!foundUrl) return null;

  const headers = sanitizeHeaders(nestedDownload?.headers);
  const rawMime =
    typeof data.mimeType === "string"
      ? data.mimeType
      : typeof data.mime_type === "string"
      ? data.mime_type
      : undefined;

  const extraFormat = (extraHint?.format || "").toLowerCase();
  const lowerUrl = foundUrl.toLowerCase();
  const mimeType =
    rawMime ??
    (lowerUrl.includes(".m4a") || extraFormat === "m4a"
      ? "audio/mp4"
      : lowerUrl.includes(".mp3") || extraFormat === "mp3"
      ? "audio/mpeg"
      : undefined);

  return { url: foundUrl, headers, mimeType };
}

function isProcessingResponse(data: Record<string, unknown>): boolean {
  if (data.status === "processing") return true;
  if (typeof data.msg === "string" && /^in (process|queue)/i.test(data.msg)) {
    return true;
  }
  if (
    data.data &&
    typeof data.data === "object" &&
    (data.data as Record<string, unknown>).status === "processing"
  ) {
    return true;
  }
  return false;
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (
    h === "localhost" ||
    h === "ip6-localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local")
  ) {
    return true;
  }
  const ipVer = net.isIP(h);
  if (ipVer === 4) {
    const parts = h.split(".").map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
  }
  if (ipVer === 6) {
    if (h === "::1" || h === "::") return true;
    if (h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80")) return true;
    return false;
  }
  return false;
}

function getSafeProgressUrl(data: Record<string, unknown>): string | null {
  const nestedData =
    data.data && typeof data.data === "object"
      ? (data.data as Record<string, unknown>)
      : undefined;
  const raw =
    typeof data.progress_url === "string"
      ? data.progress_url
      : typeof data.progressUrl === "string"
      ? data.progressUrl
      : typeof nestedData?.progress_url === "string"
      ? nestedData.progress_url
      : typeof nestedData?.progressUrl === "string"
      ? nestedData.progressUrl
      : null;
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" || !parsed.hostname) return null;
    if (isPrivateOrLocalHostname(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

async function pollProgressUrl(
  progressUrl: string,
  extraHint?: Record<string, string>,
  maxPollMs = PROGRESS_POLL_MAX_MS
): Promise<RapidApiResolvedAudio> {
  const deadline = Date.now() + maxPollMs;

  for (let attempt = 0; attempt < PROGRESS_POLL_MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await new Promise((r) =>
        setTimeout(r, Math.min(PROGRESS_POLL_INTERVAL_MS, remaining))
      );
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;

    const res = await fetch(progressUrl, {
      method: "GET",
      signal: AbortSignal.timeout(Math.min(1_500, remaining)),
    });
    if (!res.ok) {
      throw new Error(`progress_url HTTP ${res.status}`);
    }

    const pollJson = (await res.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!pollJson || typeof pollJson !== "object") {
      throw new Error("progress_url returned invalid JSON");
    }

    const extracted = extractUrlAndHeaders(pollJson, extraHint);
    if (extracted) {
      return extracted;
    }

    const statusStr = String(pollJson.status || "").toLowerCase();
    const textStr = String(pollJson.text || "").toLowerCase();
    const progressNum = Number(pollJson.progress ?? 0);
    const isSuccessFlag = pollJson.success === true || pollJson.success === 1;

    if (
      statusStr === "failed" ||
      statusStr === "error" ||
      textStr.includes("error") ||
      textStr.includes("fail")
    ) {
      throw new Error(
        `Conversion failed: ${String(pollJson.text || pollJson.status || "error")}`
      );
    }

    if (
      (Number.isFinite(progressNum) && progressNum >= 1000) ||
      (isSuccessFlag && textStr === "finished")
    ) {
      throw new Error("Conversion finished without download_url");
    }
  }

  throw new Error("Timed out waiting for progress_url conversion");
}

async function callSingleProvider(
  provider: RapidApiProviderConfig,
  videoId: string,
  mode: "stream" | "download" = "stream"
): Promise<RapidApiResolvedAudio> {
  const paramValue =
    provider.param === "id"
      ? videoId
      : `https://www.youtube.com/watch?v=${videoId}`;

  const baseUrl = buildTargetUrl(provider.host, provider.endpoint);
  const maxAttempts = PROCESSING_RETRY_DELAYS_MS.length + 1;
  const requestTimeoutMs = mode === "stream" ? 8_000 : 12_000;
  const maxPollMs = mode === "stream" ? 3_000 : PROGRESS_POLL_MAX_MS;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const reqHeaders: Record<string, string> = {
      "x-rapidapi-key": provider.apiKey,
      "x-rapidapi-host": provider.host,
    };

    let targetUrl = baseUrl;
    let body: string | undefined;
    if (provider.method === "POST") {
      reqHeaders["Content-Type"] = "application/json";
      body = JSON.stringify({
        ...provider.extra,
        [provider.param]: paramValue,
      });
    } else {
      const parsed = new URL(baseUrl);
      for (const [k, v] of Object.entries(provider.extra)) {
        parsed.searchParams.set(k, v);
      }
      parsed.searchParams.set(provider.param, paramValue);
      targetUrl = parsed.toString();
    }

    const res = await fetch(targetUrl, {
      method: provider.method,
      headers: reqHeaders,
      body,
      signal: AbortSignal.timeout(requestTimeoutMs),
    });

    if (res.status === 429) {
      providerCooldownUntil.set(provider.host, Date.now() + COOLDOWN_429_MS);
      throw new Error(`HTTP 429 quota exceeded`);
    }

    if (!res.ok) {
      if (
        res.status === 403 ||
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504
      ) {
        providerCooldownUntil.set(
          provider.host,
          Date.now() + COOLDOWN_TRANSIENT_MS
        );
      }
      const errText = await res.text().catch(() => "");
      throw new Error(
        `HTTP ${res.status}: ${errText.slice(0, 120) || res.statusText}`
      );
    }

    const json = (await res.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!json || typeof json !== "object") {
      throw new Error("Invalid JSON response");
    }

    const extracted = extractUrlAndHeaders(json, provider.extra);
    if (extracted) {
      return extracted;
    }

    const progressUrl = getSafeProgressUrl(json);
    if (progressUrl) {
      return await pollProgressUrl(progressUrl, provider.extra, maxPollMs);
    }

    if (isProcessingResponse(json) && attempt < maxAttempts - 1) {
      await new Promise((r) =>
        setTimeout(r, PROCESSING_RETRY_DELAYS_MS[attempt])
      );
      continue;
    }

    const apiMsg =
      typeof json.msg === "string"
        ? json.msg
        : typeof json.message === "string"
        ? json.message
        : typeof json.error === "string"
        ? json.error
        : "No download URL in response";
    throw new Error(apiMsg);
  }

  throw new Error("No download URL in response");
}

export async function resolveViaRapidApi(
  videoId: string,
  options?: { mode?: "stream" | "download" }
): Promise<RapidApiResolvedAudio | null> {
  const mode = options?.mode ?? "stream";
  const providers = getConfiguredProviders();
  if (providers.length === 0) {
    return null;
  }

  const cached = getCachedRapidApi(videoId);
  if (cached) {
    return cached;
  }

  const existing = inflightRapidApi.get(videoId);
  if (existing) {
    return existing;
  }

  const run = (async (): Promise<RapidApiResolvedAudio | null> => {
    const errors: string[] = [];
    const now = Date.now();

    for (const provider of providers) {
      const cooldownUntil = providerCooldownUntil.get(provider.host) ?? 0;
      if (now < cooldownUntil) {
        errors.push(`${provider.host}: in 429 cooldown`);
        continue;
      }

      try {
        const result = await callSingleProvider(provider, videoId, mode);
        setCachedRapidApi(videoId, result);
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Provider failed";
        errors.push(`${provider.host}: ${msg}`);
      }
    }

    throw new Error(`RapidAPI failed (${errors.join("; ")})`);
  })();

  inflightRapidApi.set(videoId, run);
  try {
    return await run;
  } finally {
    inflightRapidApi.delete(videoId);
  }
}
