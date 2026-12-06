import { Icon } from '../core/Icon.tsx';
import { IconButton } from '../core/IconButton.tsx';

export interface FileRowProps {
  /** table · folder · file-spreadsheet · file-text · database */
  icon?: string;
  name: string;
  /** Row count or file size. */
  meta?: string;
  /** Indent level (26px per level). */
  depth?: number;
  expandable?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  /** Already attached to the composer → check icon. */
  inContext?: boolean;
  /** Shows the add-to-context button. */
  onAdd?: () => void;
  mono?: boolean;
}

export function FileRow({
  icon = 'table',
  name,
  meta,
  depth = 0,
  expandable = false,
  expanded = false,
  onToggle,
  inContext = false,
  onAdd,
  mono = true,
}: FileRowProps) {
  return (
    <div
      style={{ paddingLeft: 4 + depth * 26 }}
      className="flex items-center gap-2 min-h-[32px] pr-1 rounded-sm text-fg-3 hover:bg-surface-message transition-colors duration-150"
    >
      {expandable && (
        <button
          type="button"
          aria-label="Toggle"
          aria-expanded={expanded}
          onClick={onToggle}
          className="w-[18px] h-[18px] flex items-center justify-center bg-transparent border-0 p-0 text-text-label cursor-pointer rounded-xs"
          style={{
            transform: expanded ? 'rotate(90deg)' : 'none',
            transition: 'transform var(--dur-fast)',
          }}
        >
          <Icon name="chevron-right" size={13} />
        </button>
      )}
      <Icon name={icon} size={14} color="var(--text-muted)" />
      <span
        className={[
          'flex-1 min-w-0 text-[12.5px] text-fg-2 truncate',
          mono ? 'font-mono' : 'font-sans',
        ].join(' ')}
      >
        {name}
      </span>
      {meta && (
        <span className="text-[11.5px] text-text-faint whitespace-nowrap tabular-nums">
          {meta}
        </span>
      )}
      {onAdd && (
        <IconButton
          icon={inContext ? 'check' : 'plus'}
          label={inContext ? 'In context' : 'Add to context'}
          size={26}
          onClick={onAdd}
          style={inContext ? { color: 'var(--accent-text)' } : undefined}
        />
      )}
    </div>
  );
}
