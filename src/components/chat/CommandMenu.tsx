import type React from 'react';
import { Icon } from '../core/Icon.tsx';

export interface CommandItem {
  name: string;
  desc?: string;
  icon: string;
  hint?: string;
}

export interface CommandMenuProps {
  /** "Commands" for /, "Add context" for @. */
  title?: string;
  items: CommandItem[];
  /** Highlighted row; Enter picks it. */
  activeIndex?: number;
  onPick?: (item: CommandItem) => void;
  style?: React.CSSProperties;
}

export function CommandMenu({
  title,
  items,
  activeIndex = 0,
  onPick,
  style,
}: CommandMenuProps) {
  return (
    <div
      role="listbox"
      style={{ transformOrigin: 'bottom left', ...style }}
      className="animate-ds-pop bg-surface-message border border-border rounded-xl py-1 shadow-popover max-h-[300px] overflow-auto"
    >
      {title && (
        <div className="px-3 pt-2 pb-[6px] text-[11px] tracking-[0.08em] uppercase font-semibold text-text-label">
          {title}
        </div>
      )}
      {items.map((it, i) => {
        const active = i === activeIndex;
        return (
          <button
            key={it.name}
            type="button"
            role="option"
            aria-selected={active}
            onMouseDown={(e) => {
              // Prevent textarea blur before the pick registers.
              e.preventDefault();
              onPick?.(it);
            }}
            className={[
              'w-full flex items-center gap-[10px] px-3 py-2 border-0 text-inherit font-sans text-left cursor-pointer transition-colors duration-150',
              active ? 'bg-surface-active' : 'bg-transparent hover:bg-surface-active',
            ].join(' ')}
          >
            <Icon name={it.icon} size={15} color="var(--text-muted)" />
            <span className="font-mono text-[12.5px] text-fg-1 whitespace-nowrap">
              {it.name}
            </span>
            <span className="flex-1 min-w-0 text-[12.5px] text-text-muted truncate">
              {it.desc}
            </span>
            {it.hint && (
              <span className="text-[11.5px] text-text-faint whitespace-nowrap">
                {it.hint}
              </span>
            )}
          </button>
        );
      })}
      {items.length === 0 && (
        <div className="px-3 pt-2 pb-3 text-[13px] text-text-label">No matches</div>
      )}
    </div>
  );
}
