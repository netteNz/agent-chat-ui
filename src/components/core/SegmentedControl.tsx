import type React from 'react';
import { Icon } from './Icon.tsx';

export interface SegmentedOption {
  value: string;
  label: string;
  icon?: string;
}

export interface SegmentedControlProps {
  options: SegmentedOption[];
  value: string;
  onChange?: (value: string) => void;
  style?: React.CSSProperties;
  className?: string;
}

export function SegmentedControl({
  options,
  value,
  onChange,
  style,
  className = '',
}: SegmentedControlProps) {
  return (
    <div
      role="tablist"
      style={style}
      className={[
        'flex gap-[1px] bg-border border border-border rounded-md overflow-hidden w-fit',
        className,
      ].filter(Boolean).join(' ')}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange?.(o.value)}
            className={[
              // focus-inset: the container clips overflow, so an outside ring would be cut off.
              'focus-inset flex items-center gap-[6px] h-[30px] px-[10px] border-0 cursor-pointer font-sans text-meta font-semibold transition-colors duration-(--dur-fast)',
              active
                ? 'bg-accent text-text-on-accent'
                : 'bg-surface-pane text-fg-3 hover:bg-surface-hover hover:text-fg-1',
            ].join(' ')}
          >
            {o.icon && <Icon name={o.icon} size={13} />}
            <span>{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
