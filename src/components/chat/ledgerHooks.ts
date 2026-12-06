import React from 'react';

// ---- shared 1 Hz clock ----------------------------------------------------------------------
// Live elapsed figures need "now", but a timer per row would re-render the thread many times a
// second and never stop. One module-level interval runs only while at least one live turn is
// subscribed, ticks once a second, and is torn down when the last subscriber leaves.
const listeners = new Set<() => void>();
let timer: number | undefined;
let snapshot = Date.now() / 1000;

function subscribeTick(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    snapshot = Date.now() / 1000;
    timer = window.setInterval(() => {
      snapshot = Date.now() / 1000;
      listeners.forEach((l) => l());
    }, 1000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== undefined) {
      window.clearInterval(timer);
      timer = undefined;
    }
  };
}

const noopSubscribe = () => () => {};

function getTickSnapshot(): number {
  // With no ticker running the cached value can be stale; refresh it (rarely, so the snapshot
  // stays referentially stable across the repeated reads React makes within one render).
  if (listeners.size === 0) {
    const now = Date.now() / 1000;
    if (now - snapshot > 1.5) snapshot = now;
  }
  return snapshot;
}

/** Seconds since epoch, updating once a second while `active`; frozen (no timer) otherwise. */
export function useNow(active: boolean): number {
  return React.useSyncExternalStore(active ? subscribeTick : noopSubscribe, getTickSnapshot);
}

/**
 * True when the observed element is narrower than `px`. Below that the 72px gutter costs too much
 * of the line, so the ledger collapses to one inline summary instead. Done with a ResizeObserver
 * (rather than a CSS container query) so only one of the two variants is ever in the DOM.
 */
export function useNarrow(ref: React.RefObject<HTMLElement | null>, px: number): boolean {
  const [narrow, setNarrow] = React.useState(false);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setNarrow(w < px);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, px]);
  return narrow;
}

