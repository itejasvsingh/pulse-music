"use client";

import { Search, SlidersHorizontal, X } from "lucide-react";
import type { LibrarySortKey } from "@/lib/library-sort";

export interface SortOption<T extends string = LibrarySortKey> {
  key: T;
  label: string;
}

const DEFAULT_SORT_OPTIONS: SortOption<LibrarySortKey>[] = [
  { key: "dateAdded", label: "Default" },
  { key: "title", label: "Title" },
  { key: "artist", label: "Artist" },
  { key: "duration", label: "Duration" },
  { key: "provider", label: "Provider" },
];

interface PullDownFilterBarProps<T extends string = LibrarySortKey> {
  open: boolean;
  onToggleOpen: (next: boolean) => void;
  query: string;
  onQueryChange: (q: string) => void;
  sortBy: T;
  onSortChange: (sort: T) => void;
  placeholder?: string;
  sortOptions?: SortOption<T>[];
}

export function PullDownFilterBar<T extends string = LibrarySortKey>({
  open,
  onToggleOpen,
  query,
  onQueryChange,
  sortBy,
  onSortChange,
  placeholder = "Filter tracks...",
  sortOptions = DEFAULT_SORT_OPTIONS as unknown as SortOption<T>[],
}: PullDownFilterBarProps<T>) {
  if (!open && !query) {
    return (
      <div className="flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-500">
        <span>Pull down to search & sort</span>
        <button
          type="button"
          onClick={() => onToggleOpen(true)}
          className="inline-flex items-center gap-1 rounded-full bg-zinc-100 dark:bg-zinc-800/80 px-2.5 py-1 font-medium text-zinc-600 dark:text-zinc-300 transition hover:bg-zinc-200 dark:hover:bg-zinc-700"
        >
          <SlidersHorizontal className="h-3 w-3" />
          Filter
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/90 dark:bg-zinc-900/90 p-3">
      <div className="relative flex items-center gap-2">
        <Search className="pointer-events-none absolute left-3 h-4 w-4 text-zinc-500 dark:text-zinc-400" />
        <input
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={placeholder}
          className="min-w-0 flex-1 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 py-2 pl-9 pr-8 text-base sm:text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400 outline-none focus:border-violet-500/60"
        />
        <button
          type="button"
          onClick={() => {
            onQueryChange("");
            onToggleOpen(false);
          }}
          aria-label="Close filter"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-500 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-800 hover:text-zinc-700 dark:hover:text-zinc-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {sortOptions.map((opt) => {
          const active = sortBy === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              onClick={() => onSortChange(opt.key)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition active:scale-95 ${
                active
                  ? "pulse-accent-btn"
                  : "bg-white dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-700"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
