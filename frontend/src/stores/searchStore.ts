"use client";

import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import type { Track, TrackSource } from "@/lib/types";

interface SearchState {
  query: string;
  sourceFilter: TrackSource | "all";
  results: Track[];
  searching: boolean;
  error: string | null;
  suggestions: string[];
  showSuggestions: boolean;
  recentSearches: string[];
}

interface SearchActions {
  setQuery: (query: string) => void;
  setSourceFilter: (filter: TrackSource | "all") => void;
  setResults: (results: Track[]) => void;
  setSearching: (searching: boolean) => void;
  setError: (error: string | null) => void;
  setSuggestions: (suggestions: string[]) => void;
  setShowSuggestions: (show: boolean) => void;
  addRecentSearch: (query: string) => void;
  clearRecentSearches: () => void;
  clearSearch: () => void;
}

const initialState: SearchState = {
  query: "",
  sourceFilter: "all",
  results: [],
  searching: false,
  error: null,
  suggestions: [],
  showSuggestions: false,
  recentSearches: [],
};

export const useSearchStore = create<SearchState & SearchActions>()(
  subscribeWithSelector((set) => ({
    ...initialState,

    setQuery: (query) => set({ query }),
    setSourceFilter: (sourceFilter) => set({ sourceFilter }),
    setResults: (results) => set({ results, searching: false, error: null }),
    setSearching: (searching) => set({ searching }),
    setError: (error) => set({ error, searching: false }),
    setSuggestions: (suggestions) => set({ suggestions }),
    setShowSuggestions: (showSuggestions) => set({ showSuggestions }),
    addRecentSearch: (query) =>
      set((state) => {
        const trimmed = query.trim();
        if (!trimmed) return state;
        const filtered = state.recentSearches.filter((s) => s !== trimmed);
        return { recentSearches: [trimmed, ...filtered].slice(0, 10) };
      }),
    clearRecentSearches: () => set({ recentSearches: [] }),
    clearSearch: () => set({ query: "", results: [], suggestions: [], showSuggestions: false, error: null }),
  }))
);

export const useSearchQuery = () => useSearchStore((state) => state.query);
export const useSearchResults = () => useSearchStore((state) => state.results);
export const useSearching = () => useSearchStore((state) => state.searching);
export const useSearchError = () => useSearchStore((state) => state.error);
export const useSearchSuggestions = () => useSearchStore((state) => state.suggestions);
export const useShowSuggestions = () => useSearchStore((state) => state.showSuggestions);
export const useRecentSearches = () => useSearchStore((state) => state.recentSearches);
