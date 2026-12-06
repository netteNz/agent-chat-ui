import type React from 'react';
import { Icon } from './Icon.tsx';
import { IconButton } from './IconButton.tsx';

export type ContextKind = 'table' | 'file' | 'doc' | 'source';

export interface ChipProps {
  /** Picks the icon: table → table, file → file-spreadsheet, doc → file-text, source → database. */
  kind?: ContextKind;
  icon?: string;
  /** Table or file name — rendered in mono. */
  label: string;
  /** When set, renders a remove button (composer context chips). */
  onRemove?: () => void;
  style?: React.CSSProperties;
  className?: string;
}

const KIND_ICON: Record<ContextKind, string> = {
  table: 'table',
  file: 'file-spreadsheet',
  doc: 'file-text',
  source: 'database',
};

export function Chip({
  kind = 'table',
  icon,
  label,
  onRemove,
  style,
  className = '',
}: ChipProps) {
  return (
    <span
      style={style}
      className={[
        'inline-flex items-center gap-[6px] rounded-sm bg-surface-active text-fg-3 font-mono text-[11.5px] whitespace-nowrap',
        onRemove ? 'h-[26px] pl-2 pr-1' : 'h-[24px] px-2',
        className,
      ].filter(Boolean).join(' ')}
    >
      <Icon name={icon ?? KIND_ICON[kind]} size={12} />
      <span>{label}</span>
      {onRemove && (
        <IconButton icon="x" label={`Remove ${label}`} size={18} onClick={onRemove} />
      )}
    </span>
  );
}
