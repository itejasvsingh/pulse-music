import type { NextConfig } from "next";
import withPWA from "next-pwa";

const nextConfig: NextConfig = {
  /* config options here */
  env: { NEXT_PUBLIC_VERSION: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local" },
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    turbopackPluginRuntimeStrategy: "forceWorkerThreads",
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-eval' 'unsafe-inline' https://www.googletagmanager.com https://www.gstatic.com",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' data: https://fonts.gstatic.com",
              "img-src 'self' data: blob: https:",
              "connect-src 'self' https://*.firebaseio.com https://*.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com wss://*.firebaseio.com https://pulse-music-v64c.onrender.com https://*.saavncdn.com",
              "media-src 'self' blob: https:",
              "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com",
              "worker-src 'self' blob:",
              "manifest-src 'self'",
            ].join("; "),
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Cross-Origin-Opener-Policy",
            value: "same-origin-allow-popups",
          },
          {
            key: "Cross-Origin-Resource-Policy",
            value: "cross-origin",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
        ],
      },
    ];
  },
};
const withPWAConfig = withPWA({
  dest: "public",
  register: true,
  skipWaiting: true,
  disable: process.env.NODE_ENV === "development",
  buildExcludes: [/middleware-manifest\.json$/],
  runtimeCaching: [
    {
      urlPattern: /^https:\/\/pulse-music-v64c\.onrender\.com\/api\/audio\//,
      handler: "CacheFirst",
      options: {
        cacheName: "audio-streams",
        expiration: { maxEntries: 200, maxAgeSeconds: 7 * 24 * 60 * 60 },
        cacheableResponse: { statuses: [0, 200, 206] },
        rangeRequests: true,
      },
    },
    {
      urlPattern: /^https:\/\/.*\.ytimg\.com\/.*\.(jpg|png|webp)$/,
      handler: "CacheFirst",
      options: {
        cacheName: "artwork",
        expiration: { maxEntries: 500, maxAgeSeconds: 30 * 24 * 60 * 60 },
      },
    },
    {
      urlPattern: /^https:\/\/.*\.googleapis\.com\/.*/,
      handler: "StaleWhileRevalidate",
      options: { cacheName: "google-fonts" },
    },
    {
      urlPattern: /^https:\/\/.*\.gstatic\.com\/.*/,
      handler: "StaleWhileRevalidate",
      options: { cacheName: "gstatic" },
    },
    {
      urlPattern: /^https:\/\/.*\.firebaseio\.com\/.*/,
      handler: "NetworkFirst",
      options: {
        cacheName: "firebase-api",
        networkTimeoutSeconds: 10,
        cacheableResponse: { statuses: [0, 200] },
      },
    },
    {
      urlPattern: /^https:\/\/pulse-music-v64c\.onrender\.com\/api\/(search|stream|related|suggest|trending|import-spotify)\//,
      handler: "StaleWhileRevalidate",
      options: {
        cacheName: "music-api",
        expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 },
      },
    },
  ],
} as any); // eslint-disable-line @typescript-eslint/no-explicit-any

export default withPWAConfig(nextConfig as any); // eslint-disable-line @typescript-eslint/no-explicit-any
