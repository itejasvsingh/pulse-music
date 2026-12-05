export interface RapidApiResolvedAudio {
  url: string;
  headers?: Record<string, string>;
  mimeType?: string;
}

const RAPIDAPI_CACHE_TTL_MS = 25 * 60 * 1000;
const RAPIDAPI_CACHE_MAX_ENTRIES = 200;
const rapidApiCache = new Map<
  string,
  { result: RapidApiResolvedAudio; expiresAt: number }
>();
const inflightRapidApi = new Map<
  string,
  Promise<RapidApiResolvedAudio | null>
>();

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

export function isRapidApiConfigured(): boolean {
  return Boolean(
    process.env.RAPIDAPI_KEY?.trim() &&
      process.env.RAPIDAPI_YT_HOST?.trim() &&
      process.env.RAPIDAPI_YT_ENDPOINT?.trim()
  );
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

function extractUrlAndHeaders(
  data: Record<string, unknown>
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

  const candidates = [
    data.link,
    data.downloadUrl,
    data.download_url,
    data.url,
    nestedDownload?.url,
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
  const mimeType =
    rawMime ??
    (foundUrl.toLowerCase().includes(".mp3")
      ? "audio/mpeg"
      : foundUrl.toLowerCase().includes(".m4a")
      ? "audio/mp4"
      : undefined);

  return { url: foundUrl, headers, mimeType };
}

function isProcessingResponse(data: Record<string, unknown>): boolean {
  if (data.status === "processing") return true;
  if (
    data.data &&
    typeof data.data === "object" &&
    (data.data as Record<string, unknown>).status === "processing"
  ) {
    return true;
  }
  return false;
}

export async function resolveViaRapidApi(
  videoId: string
): Promise<RapidApiResolvedAudio | null> {
  const apiKey = process.env.RAPIDAPI_KEY?.trim();
  const host = process.env.RAPIDAPI_YT_HOST?.trim();
  const endpoint = process.env.RAPIDAPI_YT_ENDPOINT?.trim();
  if (!apiKey || !host || !endpoint) {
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
    const method =
      process.env.RAPIDAPI_YT_METHOD?.trim().toUpperCase() === "POST"
        ? "POST"
        : "GET";
    const param = process.env.RAPIDAPI_YT_PARAM?.trim() || "url";
    const paramValue =
      param === "id" ? videoId : `https://www.youtube.com/watch?v=${videoId}`;

    const baseUrl = buildTargetUrl(host, endpoint);
    const maxAttempts = 3; // initial + up to 2 processing retries

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const reqHeaders: Record<string, string> = {
        "x-rapidapi-key": apiKey,
        "x-rapidapi-host": host,
      };

      let targetUrl = baseUrl;
      let body: string | undefined;
      if (method === "POST") {
        reqHeaders["Content-Type"] = "application/json";
        body = JSON.stringify({ [param]: paramValue });
      } else {
        const parsed = new URL(baseUrl);
        parsed.searchParams.set(param, paramValue);
        targetUrl = parsed.toString();
      }

      const res = await fetch(targetUrl, {
        method,
        headers: reqHeaders,
        body,
        signal: AbortSignal.timeout(30_000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(
          `RapidAPI HTTP ${res.status}: ${errText.slice(0, 160) || res.statusText}`
        );
      }

      const json = (await res.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;
      if (!json || typeof json !== "object") {
        throw new Error("RapidAPI returned invalid JSON");
      }

      const extracted = extractUrlAndHeaders(json);
      if (extracted) {
        setCachedRapidApi(videoId, extracted);
        return extracted;
      }

      if (isProcessingResponse(json) && attempt < maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }

      const apiMsg =
        typeof json.msg === "string"
          ? json.msg
          : typeof json.message === "string"
          ? json.message
          : typeof json.error === "string"
          ? json.error
          : "No download URL in RapidAPI response";
      throw new Error(`RapidAPI: ${apiMsg}`);
    }

    return null;
  })();

  inflightRapidApi.set(videoId, run);
  try {
    return await run;
  } finally {
    inflightRapidApi.delete(videoId);
  }
}
