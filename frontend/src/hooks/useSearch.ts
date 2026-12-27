"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  parseSearchQuerySource,
  type SearchProviderFilter,
} from "@/lib/search-filter";
import type { Track } from "@/lib/types";

const SUGGEST_CACHE_TTL_MS = 10 * 60 * 1000;
const SUGGEST_CACHE_MAX = 100;
const suggestCache = new Map<
  string,
  { suggestions: string[]; expiresAt: number }
>();

export function useSearch() {
  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<SearchProviderFilter>("all");
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  /** The search the results are for. Empty before the first one. */
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const searchSeqRef = useRef<number>(0);
  const searchControllerRef = useRef<AbortController | null>(null);
  const searchCacheRef = useRef<
    Map<string, { tracks: Track[]; expiresAt: number }>
  >(new Map());

  const runSearch = useCallback(
    async (q: string, overrideSource?: SearchProviderFilter, fresh = false) => {
      const trimmed = q.trim();
      if (!trimmed) return;
      setSubmittedQuery(trimmed);
      const parsed = parseSearchQuerySource(trimmed);
      const activeFilter = overrideSource ?? sourceFilter;
      const effectiveSource =
        parsed.source !== "all" ? parsed.source : activeFilter;
      const cacheKey = `${effectiveSource}:${parsed.cleanQuery.toLowerCase()}`;
      const cached = searchCacheRef.current.get(cacheKey);
      if (!fresh && cached && Date.now() < cached.expiresAt) {
        searchControllerRef.current?.abort();
        setShowSuggestions(false);
        setSearchError(null);
        setSearching(false);
        setSearchResults(cached.tracks);
        return;
      }

      searchControllerRef.current?.abort();
      const controller = new AbortController();
      searchControllerRef.current = controller;
      const seq = ++searchSeqRef.current;

      setShowSuggestions(false);
      setSearching(true);
      setSearchError(null);
      // Never leave the previous search's songs under a new search
      setSearchResults([]);
      try {
        const res = await fetch(
          `/api/music/search?q=${encodeURIComponent(parsed.cleanQuery)}&source=${effectiveSource}`,
          { signal: controller.signal }
        );
        const data = await res.json();
        if (seq !== searchSeqRef.current) return;
        if (!res.ok) {
          throw new Error(data?.error || "Search failed");
        }
        const tracks: Track[] = data.tracks ?? [];
        const cache = searchCacheRef.current;
        const now = Date.now();
        for (const [k, v] of cache) {
          if (now >= v.expiresAt) cache.delete(k);
        }
        if (cache.size >= 30) {
          const oldestKey = cache.keys().next().value;
          if (oldestKey !== undefined) cache.delete(oldestKey);
        }
        cache.set(cacheKey, { tracks, expiresAt: now + 10 * 60 * 1000 });
        setSearchResults(tracks);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (seq !== searchSeqRef.current) return;
        console.warn("Search failed", err);
        setSearchError(
          navigator.onLine === false
            ? "You're offline. Your downloads are in Library."
            : "Search isn't working right now."
        );
      } finally {
        if (seq === searchSeqRef.current) {
          setSearching(false);
        }
      }
    },
    [sourceFilter]
  );

  const clearSearch = useCallback(() => {
    searchControllerRef.current?.abort();
    searchSeqRef.current += 1;
    setSearching(false);
    setSubmittedQuery("");
    setQuery("");
    setSuggestions([]);
    setShowSuggestions(false);
    setSearchResults([]);
    setSearchError(null);
  }, []);

  // Live debounced autocomplete suggestions (350ms, 10-min module cache)
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return;
    }

    const cacheKey = trimmed.toLowerCase();
    const cached = suggestCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      const id = setTimeout(() => setSuggestions(cached.suggestions), 0);
      return () => clearTimeout(id);
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/music/suggest?q=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { suggestions?: string[] };
        const items = data.suggestions ?? [];
        const now = Date.now();
        for (const [k, v] of suggestCache) {
          if (now >= v.expiresAt) suggestCache.delete(k);
        }
        if (suggestCache.size >= SUGGEST_CACHE_MAX) {
          const oldestKey = suggestCache.keys().next().value;
          if (oldestKey !== undefined) suggestCache.delete(oldestKey);
        }
        suggestCache.set(cacheKey, {
          suggestions: items,
          expiresAt: now + SUGGEST_CACHE_TTL_MS,
        });
        setSuggestions(items);
      } catch {
        // Ignore aborted or offline suggestion requests
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  return {
    query,
    setQuery,
    sourceFilter,
    setSourceFilter,
    searchResults,
    searching,
    searchError,
    submittedQuery,
    suggestions,
    showSuggestions,
    setShowSuggestions,
    runSearch,
    clearSearch,
  };
}
