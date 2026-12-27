import type { TrackSource } from "@/lib/types";

/** A quiet note of where a song plays from, for the end of its artist line. */
export function SourceTag({ source }: { source: TrackSource }) {
  const youtube = source === "youtube";
  return (
    <span className="shrink-0 text-[0.75rem] font-medium tracking-wide opacity-75">
      <span aria-hidden="true">{youtube ? "YT" : "Saavn"}</span>
      <span className="sr-only">from {youtube ? "YouTube" : "Saavn"}</span>
    </span>
  );
}
