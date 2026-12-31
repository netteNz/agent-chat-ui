import React from 'react';

/** `thread` is the thread's fixed width in the artifact layout; elsewhere it takes what is left. */
export type ResizablePane = 'history' | 'inspector' | 'thread';

/** `initial` mirrors the token of the same variable in tokens/spacing.css. */
export const PANES = {
  history: { cssVar: '--history-w', track: 1, initial: 264, min: 200, max: 480 },
  thread: { cssVar: '--thread-w-narrow', track: 2, initial: 440, min: 320, max: 1000 },
  inspector: { cssVar: '--inspector-w', track: 3, initial: 480, min: 320, max: 1400 },
} as const;

const HISTORY_MAX_SHARE = 0.4;
/** What the flexible column keeps, whichever pane is in it. */
const FLEX_MIN = { thread: 360, inspector: 320 };
const STORAGE_KEY = 'agent-chat:pane-widths';

type Widths = Partial<Record<ResizablePane, number>>;

function load(): Widths {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}');
    const out: Widths = {};
    for (const pane of Object.keys(PANES) as ResizablePane[]) {
      const px = (raw as Record<string, unknown> | null)?.[pane];
      if (typeof px === 'number' && Number.isFinite(px)) {
        out[pane] = Math.max(PANES[pane].min, Math.min(PANES[pane].max, px));
      }
    }
    return out;
  } catch {
    return {}; // storage blocked or corrupted: use the defaults
  }
}

function save(widths: Widths) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(widths));
  } catch {
    // Not remembered; resizing still works for this visit.
  }
}

/** A width that still fits after the window shrinks. Percentages are of the app's grid. */
function cssWidth(pane: ResizablePane, px: number, histOpen: boolean): string {
  if (pane === 'history') return `min(${px}px, ${HISTORY_MAX_SHARE * 100}%)`;
  const flexMin = pane === 'inspector' ? FLEX_MIN.thread : FLEX_MIN.inspector;
  const history = histOpen ? 'var(--history-w)' : '0px';
  return `max(${PANES[pane].min}px, min(${px}px, 100% - var(--rail-w) - ${history} - ${flexMin}px))`;
}

export interface PaneSizesOptions {
  rootRef: React.RefObject<HTMLElement | null>;
  histOpen: boolean;
  /** Artifact layout: the inspector is the flexible column, not the thread. */
  artifact: boolean;
  /** Off in the compact layout, which keeps the default widths. */
  enabled: boolean;
}

/** Pane widths the user dragged, remembered in this browser. */
export function usePaneSizes({ rootRef, histOpen, artifact, enabled }: PaneSizesOptions) {
  const [widths, setWidths] = React.useState<Widths>(load);

  const style: Record<string, string> = {};
  if (enabled) {
    for (const pane of Object.keys(PANES) as ResizablePane[]) {
      const px = widths[pane];
      if (px !== undefined) style[PANES[pane].cssVar] = cssWidth(pane, px, histOpen);
    }
  }

  const update = (pane: ResizablePane, px: number | undefined) => {
    rootRef.current?.removeAttribute('data-resizing');
    const next = { ...widths, [pane]: px };
    setWidths(next);
    save(next); // JSON drops undefined, so a reset pane is forgotten
  };

  const resizerProps = (pane: ResizablePane) => {
    const { track, initial, min, max, cssVar } = PANES[pane];
    const value = widths[pane] ?? initial;
    return {
      value,
      min,
      max,
      direction: pane === 'inspector' ? (-1 as const) : (1 as const),
      measure: () => {
        const root = rootRef.current;
        // The browser resolves the columns to px. jsdom doesn't, hence the fallbacks.
        const tracks = root
          ? getComputedStyle(root).gridTemplateColumns.split(' ').map(Number.parseFloat)
          : [];
        const width = tracks[track] ?? NaN;
        const flexible = tracks[artifact ? 3 : 2] ?? NaN;
        if (!root || !Number.isFinite(width) || !Number.isFinite(flexible)) return { width: value, max };
        const spare = flexible - (artifact ? FLEX_MIN.inspector : FLEX_MIN.thread);
        const share = pane === 'history' ? root.clientWidth * HISTORY_MAX_SHARE : max;
        return { width, max: Math.min(max, share, width + Math.max(0, spare)) };
      },
      // Straight to the DOM: re-rendering a long thread on every pointer move would stutter.
      onResize: (px: number) => {
        rootRef.current?.setAttribute('data-resizing', '');
        rootRef.current?.style.setProperty(cssVar, cssWidth(pane, px, histOpen));
      },
      onCommit: (px: number) => update(pane, px),
      onReset: () => update(pane, undefined),
    };
  };

  return { style: style as React.CSSProperties, resizerProps };
}
