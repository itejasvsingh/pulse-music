export interface HistoryLike {
  state: unknown;
  pushState(data: unknown, unused: string): void;
  replaceState(data: unknown, unused: string): void;
  go(delta: number): void;
}

export interface WindowLike {
  addEventListener(type: "popstate", listener: () => void): void;
  removeEventListener(type: "popstate", listener: () => void): void;
}

/**
 * Keeps one browser history entry per open UI layer, so the Android Back
 * button closes the top layer instead of leaving the app.
 */
export function createBackStack(
  history: HistoryLike,
  win: WindowLike,
  onBack: () => void
) {
  let entries = 0;
  let ignoredPops = 0;

  const state = history.state as { pulseBack?: boolean } | null;
  if (state && state.pulseBack) {
    history.replaceState(null, "");
  }

  const onPop = () => {
    if (ignoredPops > 0) {
      ignoredPops -= 1;
      return;
    }
    if (entries === 0) return;
    entries -= 1;
    onBack();
  };

  win.addEventListener("popstate", onPop);

  return {
    sync(depth: number) {
      while (entries < depth) {
        history.pushState({ pulseBack: true }, "");
        entries += 1;
      }
      if (depth < entries) {
        const diff = entries - depth;
        entries = depth;
        ignoredPops += 1;
        history.go(-diff);
      }
    },
    dispose() {
      win.removeEventListener("popstate", onPop);
    },
  };
}
