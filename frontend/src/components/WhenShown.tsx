import { memo, type ReactNode } from "react";

interface WhenShownProps {
  shown: boolean;
  children: ReactNode;
}

/** Keeps a screen in place while it is hidden, without redrawing it for changes nobody can see. */
export const WhenShown = memo(
  function WhenShown({ shown, children }: WhenShownProps) {
    return <div className={shown ? "" : "hidden"}>{children}</div>;
  },
  (before, after) => !before.shown && !after.shown
);
