"use client";

import { useState } from "react";
import { BottomSheet } from "@/components/BottomSheet";

const BUTTON = "h-[3.25rem] flex-1 rounded-2xl text-base font-semibold transition active:scale-[0.98]";

interface NameSheetProps {
  open: boolean;
  title: string;
  placeholder: string;
  initialName?: string;
  submitLabel: string;
  onSubmit: (name: string) => void;
  onClose: () => void;
}

/** Asks for a name: a new playlist, a folder, or a rename. */
export function NameSheet({ open, onClose, ...props }: NameSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} label={props.title}>
      <NameForm {...props} onClose={onClose} />
    </BottomSheet>
  );
}

function NameForm({ title, placeholder, initialName = "", submitLabel, onSubmit, onClose }: Omit<NameSheetProps, "open">) {
  const [name, setName] = useState(initialName);
  const trimmed = name.trim();
  return (
    <form
      className="space-y-4 px-3 pb-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!trimmed) return;
        onClose();
        onSubmit(trimmed);
      }}
    >
      <label htmlFor="name-sheet" className="block text-xl font-semibold tracking-tight">
        {title}
      </label>
      <input
        id="name-sheet"
        autoFocus
        autoComplete="off"
        value={name}
        maxLength={80}
        placeholder={placeholder}
        onChange={(e) => setName(e.target.value)}
        className="h-14 w-full rounded-2xl bg-zinc-100 px-4 text-base outline-none placeholder:text-zinc-500 focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] dark:bg-zinc-800 dark:placeholder:text-zinc-400"
      />
      <div className="flex gap-2">
        <button type="button" onClick={onClose} className={`${BUTTON} bg-zinc-100 dark:bg-zinc-800`}>
          Cancel
        </button>
        <button type="submit" disabled={!trimmed} className={`${BUTTON} pulse-accent-btn disabled:opacity-40`}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

interface ConfirmSheetProps {
  open: boolean;
  title: string;
  text: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** Red, for things that can't be undone. */
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmSheet({ open, title, text, confirmLabel, cancelLabel = "Keep", danger = true, onConfirm, onClose }: ConfirmSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} label={title}>
      <div className="space-y-4 px-3 pb-2">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
          <p className="text-base text-zinc-600 dark:text-zinc-300">{text}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className={`${BUTTON} bg-zinc-100 dark:bg-zinc-800`}>
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onConfirm();
            }}
            className={`${BUTTON} ${danger ? "bg-rose-600 text-white" : "pulse-accent-btn"}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}
