import type { ReactNode } from "react";

/** Large title at the top of a tab, with its actions on the right. */
export function ScreenHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex items-center justify-between pt-3">
      <h1 className="text-[2.6rem] font-bold leading-none tracking-[-0.05em]">{title}</h1>
      <div className="-mr-2 flex items-center">{children}</div>
    </header>
  );
}

export const ICON_BUTTON =
  "flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition hover:bg-zinc-200/60 active:scale-95 dark:hover:bg-zinc-800";

export function SectionTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-2 flex min-h-11 items-center justify-between gap-3">
      <h2 className="text-[1.35rem] font-semibold leading-tight tracking-[-0.025em]">{title}</h2>
      {children}
    </div>
  );
}

export const TEXT_BUTTON =
  "-mr-2 shrink-0 rounded-xl px-2 py-2.5 text-sm font-medium text-zinc-500 hover:text-foreground dark:text-zinc-400";
