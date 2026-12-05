import net from "node:net";

export const RELAY_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Range",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
};

const ALLOWED_HTTPS_SUFFIXES = [
  "saavncdn.com",
  "googlevideo.com",
  "up.railway.app",
  "123tokyo.xyz",
  "oceansaver.in",
  "ytjar.info",
  "yt-download.org",
  "vdownloaders.com",
  "loader.to",
  "ddownr.com",
  "cobalt.tools",
];

const ALLOWED_EXACT_HTTPS_HOSTS = new Set([
  "youtube-api-progress-copy-development.up.railway.app",
]);

export function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host === "ip6-localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "::" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local")
  ) {
    return true;
  }

  const ipVer = net.isIP(host);
  if (ipVer === 4) {
    const parts = host.split(".").map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
  }

  if (ipVer === 6) {
    if (host === "::1" || host === "::") return true;
    if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) {
      return true;
    }
    return false;
  }

  return false;
}

export function isAllowedRelayTarget(
  parsed: URL,
  backendUrl?: string
): boolean {
  const host = parsed.hostname.toLowerCase();

  if (isPrivateOrLoopbackHost(host)) {
    return false;
  }

  if (backendUrl) {
    try {
      const backendParsed = new URL(backendUrl);
      if (
        parsed.origin === backendParsed.origin &&
        parsed.pathname.startsWith("/api/audio/")
      ) {
        return parsed.protocol === "https:" || parsed.protocol === "http:";
      }
    } catch {
      // Ignore invalid backend URL
    }
  }

  if (parsed.protocol !== "https:") {
    return false;
  }

  if (ALLOWED_EXACT_HTTPS_HOSTS.has(host)) {
    return true;
  }

  return ALLOWED_HTTPS_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
}
