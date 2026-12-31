import React from 'react';

const KEY_STEP = 16;

export interface PaneResizerProps {
  /** Names what is being resized, e.g. "Resize conversations". */
  label: string;
  /** Current width in px, for assistive tech. */
  value: number;
  min: number;
  max: number;
  /** 1 when moving the handle right widens the pane, -1 when it narrows it. */
  direction: 1 | -1;
  /** Grid placement. */
  className?: string;
  /** Measured when a drag or key press starts: the width on screen and the widest that fits. */
  measure: () => { width: number; max: number };
  /** Every pointer move. Must be cheap: it bypasses React state. */
  onResize: (px: number) => void;
  /** End of a drag, or one key press. */
  onCommit: (px: number) => void;
  /** Double click: back to the default width. */
  onReset: () => void;
}

/** Drag handle on the border between two panes. */
export function PaneResizer({
  label,
  value,
  min,
  max,
  direction,
  className = '',
  measure,
  onResize,
  onCommit,
  onReset,
}: PaneResizerProps) {
  const drag = React.useRef<{ x: number; width: number; max: number; px: number | null } | null>(
    null,
  );
  const clamp = (px: number, limit: number) => Math.round(Math.max(min, Math.min(limit, px)));

  const finish = () => {
    const px = drag.current?.px;
    drag.current = null;
    if (px != null) onCommit(px); // a plain click changes nothing
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuetext={`${value} pixels`}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        // Capture keeps the drag alive when the pointer outruns the handle. Absent in jsdom.
        e.currentTarget.setPointerCapture?.(e.pointerId);
        drag.current = { x: e.clientX, px: null, ...measure() };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || (d.px === null && e.clientX === d.x)) return;
        d.px = clamp(d.width + (e.clientX - d.x) * direction, d.max);
        onResize(d.px);
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        const step = { ArrowRight: KEY_STEP, ArrowLeft: -KEY_STEP }[e.key];
        if (step === undefined && e.key !== 'Home' && e.key !== 'End') return;
        e.preventDefault();
        const now = measure();
        if (e.key === 'Home') onCommit(min);
        else if (e.key === 'End') onCommit(clamp(now.max, now.max));
        else onCommit(clamp(now.width + step! * direction, now.max));
      }}
      className={`focus-inset z-10 row-start-1 h-full w-1.5 cursor-col-resize touch-none select-none hover:bg-border-hover active:bg-border-hover transition-colors duration-(--dur-fast) ${className}`}
    />
  );
}
