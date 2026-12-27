import { ArrowDown } from "lucide-react";

const LENGTH = 2 * Math.PI * 12;

/** A download arrow inside a ring that fills up. */
export function DownloadRing({ percent, className = "h-7 w-7" }: { percent: number; className?: string }) {
  const shown = Math.min(100, Math.max(3, percent)) / 100;
  return (
    <span aria-hidden="true" className={`relative inline-flex shrink-0 items-center justify-center ${className}`}>
      <svg className="absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 28 28">
        <circle cx="14" cy="14" r="12" fill="none" stroke="currentColor" strokeWidth="2.5" opacity="0.25" />
        <circle
          cx="14"
          cy="14"
          r="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={LENGTH}
          strokeDashoffset={LENGTH * (1 - shown)}
          className="text-emerald-600 transition-[stroke-dashoffset] duration-200 dark:text-emerald-400"
        />
      </svg>
      <ArrowDown className="h-1/2 w-1/2" strokeWidth={2.6} />
    </span>
  );
}
