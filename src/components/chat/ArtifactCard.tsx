import React from 'react';
import { Icon } from '../core/Icon.tsx';

export type ArtifactCardType = 'dashboard' | 'report' | 'table' | 'chart';

export interface ArtifactCardProps {
  type?: ArtifactCardType;
  title: string;
  /** "Dashboard draft", "Report draft"… */
  kind?: string;
  /** "2 charts · 1 table · v2" */
  meta?: string;
  /** Opens the artifact in the inspector pane. */
  onOpen?: () => void;
}

const ICON_BY_TYPE: Record<ArtifactCardType, string> = {
  dashboard: 'layout-dashboard',
  report: 'file-text',
  table: 'table',
  chart: 'chart-column',
};

export function ArtifactCard({
  type = 'dashboard',
  title,
  kind,
  meta,
  onOpen,
}: ArtifactCardProps) {
  // Flash the meta text (e.g. "v2" -> "v3") in accent ink when it changes after mount.
  const prevMeta = React.useRef(meta);
  const [flash, setFlash] = React.useState(false);
  React.useEffect(() => {
    if (prevMeta.current === meta) return;
    prevMeta.current = meta;
    setFlash(true);
    const t = window.setTimeout(() => setFlash(false), 1200);
    return () => window.clearTimeout(t);
  }, [meta]);

  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full flex items-center gap-[14px] p-3 rounded-xl bg-surface-raised hover:bg-surface-card-hover border border-border hover:border-border-hover text-inherit font-sans text-left cursor-pointer transition-colors duration-150"
    >
      <span className="w-[44px] h-[44px] flex-none rounded-lg flex items-center justify-center bg-accent text-text-on-accent">
        <Icon name={ICON_BY_TYPE[type]} size={20} />
      </span>
      <span className="flex-1 min-w-0 flex flex-col gap-[2px]">
        <span className="text-[14px] font-bold text-fg-1 truncate">{title}</span>
        <span
          className={['text-[12.5px]', flash ? 'text-accent-text' : 'text-text-muted'].join(' ')}
          // Snap to accent instantly, fade back slowly.
          style={{ transition: flash ? 'none' : 'color 1200ms var(--ease-out)' }}
        >
          {[kind, meta].filter(Boolean).join(' · ')}
        </span>
      </span>
      <span className="inline-flex items-center gap-[6px] text-[12.5px] font-semibold text-fg-2 whitespace-nowrap">
        Open
        <Icon name="arrow-up-right" size={14} />
      </span>
    </button>
  );
}
