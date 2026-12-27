"use client";

import { Check, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Cover } from "@/components/Cover";
import { usePopularArtists } from "@/hooks/useHomeFeed";
import { useScrollLock } from "@/hooks/useScrollLock";
import { LANGUAGES } from "@/lib/languages";
import { registerSheet } from "@/lib/sheet-stack";
import type { TastePreferences } from "@/lib/taste";
import type { DiscoverArtist } from "@/lib/types";

interface TastePickerProps {
  initial: TastePreferences | null;
  /** The first time Pulse is opened, rather than a change in Settings. */
  welcome: boolean;
  onDone: (taste: TastePreferences) => void;
  onSkip: () => void;
}

/** Two quick questions that make Home useful from the start. */
export function TastePicker({ initial, welcome, onDone, onSkip }: TastePickerProps) {
  const [step, setStep] = useState<"languages" | "artists">("languages");
  const [languages, setLanguages] = useState<string[]>(initial?.languages ?? []);
  const [artists, setArtists] = useState<DiscoverArtist[]>(initial?.artists ?? []);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<DiscoverArtist[]>([]);
  const popular = usePopularArtists(languages);
  useScrollLock(true);

  useEffect(
    () => registerSheet({ close: () => (step === "artists" ? setStep("languages") : onSkip()) }),
    [step, onSkip]
  );

  const wanted = query.trim();
  useEffect(() => {
    if (wanted.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/music/search/top?q=${encodeURIComponent(wanted)}`, { signal: controller.signal })
        .then((res) => (res.ok ? res.json() : { artists: [] }))
        .then((data: { artists: DiscoverArtist[] }) => setFound(data.artists))
        .catch(() => {});
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [wanted]);

  const shown = useMemo(() => {
    const list = wanted.length >= 2 ? found : [...artists, ...popular];
    return list.filter((artist, i) => list.findIndex((a) => a.id === artist.id) === i);
  }, [wanted, found, artists, popular]);

  const toggleLanguage = (id: string) =>
    setLanguages((list) => (list.includes(id) ? list.filter((l) => l !== id) : [...list, id]));
  const toggleArtist = (artist: DiscoverArtist) =>
    setArtists((list) => (list.some((a) => a.id === artist.id) ? list.filter((a) => a.id !== artist.id) : [...list, artist]));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={step === "languages" ? "Choose your languages" : "Choose artists you like"}
      className="fixed inset-0 z-[55] flex flex-col bg-background pt-[env(safe-area-inset-top)] text-foreground"
    >
      <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col px-5">
        <div className="flex h-14 shrink-0 items-center justify-between">
          <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400">Step {step === "languages" ? 1 : 2} of 2</p>
          <button type="button" onClick={onSkip} className="-mr-2 h-11 rounded-xl px-2 text-base font-medium text-zinc-600 dark:text-zinc-300">
            {welcome ? "Skip" : "Cancel"}
          </button>
        </div>

        {step === "languages" ? (
          <div className="min-h-0 flex-1 overflow-y-auto pb-6 pt-4">
            <h1 className="text-balance text-[2.2rem] font-bold leading-[1.02] tracking-[-0.05em]">
              {welcome ? "Welcome to Pulse. What do you listen to?" : "What do you listen to?"}
            </h1>
            <p className="mt-3 text-base text-zinc-600 dark:text-zinc-300">Pick any languages. Home will start with their charts.</p>
            <div className="mt-7 flex flex-wrap gap-2.5">
              {LANGUAGES.map((language) => {
                const on = languages.includes(language.id);
                return (
                  <button
                    key={language.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleLanguage(language.id)}
                    className={`flex h-[3.25rem] items-center gap-2 rounded-[1.15rem] px-5 text-[1.06rem] font-semibold tracking-tight transition active:scale-95 ${
                      on ? "pulse-accent-btn" : "bg-zinc-200/70 dark:bg-zinc-900"
                    }`}
                  >
                    {on && <Check className="h-5 w-5" />}
                    {language.label}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col pt-4">
            <h1 className="shrink-0 text-[2.2rem] font-bold leading-[1.02] tracking-[-0.05em]">Who do you love?</h1>
            <div className="mt-5 flex h-14 shrink-0 items-center gap-3 rounded-[1.15rem] bg-zinc-200 px-4 focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-foreground dark:bg-zinc-900">
              <Search className="h-5 w-5 shrink-0 text-zinc-500 dark:text-zinc-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search for an artist"
                placeholder="Search for an artist"
                className="min-w-0 flex-1 bg-transparent text-[1.06rem] outline-none placeholder:text-zinc-500 dark:placeholder:text-zinc-400"
              />
            </div>
            <div className="mt-5 grid min-h-0 flex-1 grid-cols-3 content-start gap-x-3 gap-y-5 overflow-y-auto pb-6">
              {shown.length === 0 &&
                wanted.length < 2 &&
                Array.from({ length: 9 }, (_, i) => (
                  <span key={i} aria-hidden="true" className="aspect-square animate-pulse rounded-full bg-zinc-200 dark:bg-zinc-900" />
                ))}
              {shown.map((artist) => {
                const on = artists.some((a) => a.id === artist.id);
                return (
                  <button key={artist.id} type="button" aria-pressed={on} onClick={() => toggleArtist(artist)} className="min-w-0 text-center transition active:scale-95">
                    <span className={`relative mx-auto mb-2 block aspect-square overflow-hidden rounded-full ${on ? "outline-4 outline-offset-2 outline-foreground" : ""}`}>
                      <Cover src={artist.image} />
                      {on && (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white">
                          <Check className="h-9 w-9" strokeWidth={3} />
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-[0.94rem] font-semibold tracking-tight">{artist.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => (step === "languages" ? setStep("artists") : onDone({ languages, artists }))}
          className="pulse-accent-btn mb-[calc(1rem+env(safe-area-inset-bottom))] mt-2 h-14 shrink-0 rounded-[1.75rem] text-base font-semibold transition active:scale-[0.98]"
        >
          {step === "languages" ? "Next" : welcome ? "Start listening" : "Save"}
        </button>
      </div>
    </div>
  );
}
