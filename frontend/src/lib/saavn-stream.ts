export function selectStreamUrls(
  trackSource: string,
  data: { url?: string; directUrl?: string; source?: string }
): { primaryUrl?: string; fallbackUrl?: string } {
  const preferDirect =
    Boolean(data.directUrl) &&
    (data.source === "rapidapi" ||
      trackSource === "saavn" ||
      data.source === "saavn");
  const primaryUrl = preferDirect ? data.directUrl : data.url;
  const fallbackUrl =
    data.directUrl && data.url && data.url !== data.directUrl
      ? preferDirect
        ? data.url
        : data.directUrl
      : undefined;
  return { primaryUrl, fallbackUrl };
}

function getInvalidResponseReason(response: Response): string | null {
  if (!response.ok) {
    return `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}`;
  }
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (
    contentType &&
    !contentType.startsWith("audio/") &&
    !contentType.startsWith("application/octet-stream")
  ) {
    return `unexpected content type ${contentType}`;
  }
  return null;
}

export async function fetchSaavnAudioWithFallback(
  primaryUrl: string,
  fallbackUrl?: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<Response> {
  const urls = [...new Set([primaryUrl, fallbackUrl].filter(Boolean))] as string[];
  if (urls.length === 0) throw new Error("No Saavn audio URL is available");

  const errors: string[] = [];
  for (const [index, url] of urls.entries()) {
    try {
      const response = await fetcher(url, { signal });
      const reason = getInvalidResponseReason(response);
      if (!reason) return response;
      await response.body?.cancel();
      errors.push(`${index === 0 ? "Saavn relay" : "Saavn fallback"}: ${reason}`);
    } catch (error) {
      if (
        signal?.aborted ||
        (error instanceof DOMException && error.name === "AbortError")
      ) {
        throw error;
      }
      const message = error instanceof Error ? error.message : "network error";
      errors.push(
        `${index === 0 ? "Saavn relay" : "Saavn fallback"}: ${message}`
      );
    }
  }

  throw new Error(`Saavn audio unavailable: ${errors.join("; ")}`);
}
