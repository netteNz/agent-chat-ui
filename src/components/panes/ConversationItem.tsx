import type React from 'react';
import { Icon } from '../core/Icon.tsx';

export interface ConversationItemProps {
  title: string;
  /** Optional secondary line (e.g. local model label). */
  subtitle?: string;
  active?: boolean;
  /** Shows a spinner while an agent run is in progress in this chat. */
  running?: boolean;
  /** Item count (projects). */
  count?: number;
  /** Leading icon (projects use "folder"). */
  icon?: string;
  onClick?: () => void;
}

export function ConversationItem({
  title,
  subtitle,
  active = false,
  running = false,
  count,
  icon,
  onClick,
}: ConversationItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={subtitle ? `${title} (${subtitle})` : title}
      className={[
        'focus-inset flex items-center w-full min-h-[32px] rounded-md border-0 cursor-pointer text-left font-sans text-ui transition-colors duration-(--dur-fast)',
        icon ? 'gap-[10px] px-2 h-[32px]' : 'gap-2 px-2 py-[6px]',
        active
          ? 'bg-surface-active text-fg-1 font-semibold'
          : 'bg-transparent text-fg-3 font-normal hover:bg-surface-hover hover:text-fg-1',
      ].join(' ')}
    >
      {icon && <Icon name={icon} size={15} color="var(--text-label)" />}
      {subtitle ? (
        <span className="flex-1 min-w-0 flex flex-col gap-[2px]">
          <span className="truncate">{title}</span>
          <span className="text-meta font-normal text-text-muted truncate">{subtitle}</span>
        </span>
      ) : (
        <span className="flex-1 min-w-0 truncate">{title}</span>
      )}
      {running && <Icon name="loader-circle" size={13} spin color="var(--accent)" />}
      {count != null && (
        <span className="text-meta text-text-faint tabular-nums">{count}</span>
      )}
    </button>
  );
}

export interface SectionLabelProps {
  children: React.ReactNode;
  meta?: string;
}

export function SectionLabel({ children, meta }: SectionLabelProps) {
  return (
    <div className="flex items-baseline gap-2 pt-4 px-2 pb-[6px]">
      <span className="text-meta font-semibold text-text-label">
        {children}
      </span>
      {meta && <span className="text-meta text-text-faint">{meta}</span>}
    </div>
  );
}
