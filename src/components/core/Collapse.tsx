import React from 'react';
import type { ReactNode } from 'react';

export interface CollapseProps {
  open: boolean;
  children: ReactNode;
}

/** Must match --dur-med in spacing.css. */
const CLOSE_MS = 220;

/**
 * Animated disclosure. Height animates via the CSS grid trick: a one-row grid
 * transitions `grid-template-rows` 0fr <-> 1fr, and the inner `min-h-0
 * overflow-hidden` wrapper lets that row shrink to zero (height:auto itself
 * can't be transitioned). Content stays mounted only while open or closing,
 * so collapsed content is absent from the DOM; `inert` + `aria-hidden` cover
 * the closing frames.
 */
export function Collapse({ open, children }: CollapseProps) {
  const [mounted, setMounted] = React.useState(open);
  // `shown` lags `open` on the way in so the 0fr -> 1fr change is a real transition.
  const [shown, setShown] = React.useState(open);

  React.useEffect(() => {
    if (open) {
      setMounted(true);
      const id = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      return () => cancelAnimationFrame(id);
    }
    setShown(false);
    const t = window.setTimeout(() => setMounted(false), CLOSE_MS);
    return () => window.clearTimeout(t);
  }, [open]);

  if (!open && !mounted) return null;

  return (
    <div
      inert={!open}
      aria-hidden={!open}
      style={{
        display: 'grid',
        gridTemplateRows: shown && open ? '1fr' : '0fr',
        transition: 'grid-template-rows var(--dur-med) var(--ease-in-out)',
      }}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}
