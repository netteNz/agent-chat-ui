import React from 'react';
import { Collapse } from '../core/Collapse.tsx';
import { Icon } from '../core/Icon.tsx';
import { Tag } from '../core/Tag.tsx';

export interface TraceSpanProps {
  name: string;
  /** tool spans draw accent bars, model spans neutral. */
  kind?: 'tool' | 'model';
  target?: string;
  /** Seconds from run start. */
  start?: number;
  /** Seconds. Omit when timing is unknown (reloaded turns): no duration text and no bar. */
  duration?: number;
  /** Total run length in seconds — scales the waterfall bar. */
  total?: number;
  input?: string;
  output?: string;
  defaultOpen?: boolean;
  /** Optional controlled open state (e.g. when jumped to via "Open in trace"). */
  open?: boolean;
  onToggle?: (nextOpen: boolean) => void;
}

export function TraceSpan({
  name,
  kind = 'tool',
  target,
  start = 0,
  duration,
  total,
  input,
  output,
  defaultOpen = false,
  open,
  onToggle,
}: TraceSpanProps) {
  const [internalOpen, setInternalOpen] = React.useState(defaultOpen);
  const isOpen = open ?? internalOpen;
  const isModel = kind === 'model';

  const handleToggle = () => {
    const next = !isOpen;
    onToggle?.(next);
    if (open === undefined) {
      setInternalOpen(next);
    }
  };

  const timed = duration != null;
  const safeTotal = total != null && total > 0 ? total : 1;

  return (
    <div
      className={[
        'border-b border-surface-active transition-colors duration-(--dur-fast)',
        isOpen ? 'bg-surface-raised' : 'bg-transparent',
      ].join(' ')}
    >
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={isOpen}
        className={[
          'w-full flex flex-col gap-2 px-5 py-[10px] bg-transparent border-0 text-inherit font-sans text-left cursor-pointer transition-colors duration-(--dur-fast)',
          isOpen ? '' : 'hover:bg-surface-message',
        ].join(' ')}
      >
        <span className="w-full flex items-center gap-[10px] min-w-0">
          <Icon
            name={isModel ? 'brain' : 'wrench'}
            size={14}
            color="var(--text-muted)"
          />
          <span className="font-mono text-mono-ui text-fg-1 whitespace-nowrap">
            {name}
          </span>
          <Tag tone="outline">{kind}</Tag>
          <span className="flex-1 min-w-0 text-meta text-text-label truncate">
            {target}
          </span>
          {timed && (
            <span className="text-meta text-fg-3 tabular-nums">
              {duration.toFixed(1)}s
            </span>
          )}
        </span>
        {timed && (
        <span className="w-full h-[6px] rounded-[3px] overflow-hidden bg-chart-track relative block">
          <span
            style={{
              left: `${(start / safeTotal) * 100}%`,
              width: `${Math.max((duration / safeTotal) * 100, 0.8)}%`,
            }}
            className={[
              'absolute top-0 bottom-0 rounded-[3px]',
              isModel ? 'bg-chart-model' : 'bg-chart-primary',
            ].join(' ')}
          />
        </span>
        )}
      </button>
      <Collapse open={isOpen && !!(input || output)}>
        <div className="px-5 pb-[14px] flex flex-col gap-2">
          {input && (
            <>
              <span className="text-meta font-semibold text-text-label">
                Input
              </span>
              <pre className="m-0 px-3 py-[10px] bg-surface-code border border-rule rounded-md font-mono text-code leading-[1.6] text-fg-3 whitespace-pre-wrap">
                {input}
              </pre>
            </>
          )}
          {output && (
            <>
              <span className="text-meta font-semibold text-text-label">
                Output
              </span>
              <pre className="m-0 px-3 py-[10px] bg-surface-code border border-rule rounded-md font-mono text-code leading-[1.6] text-fg-3 whitespace-pre-wrap">
                {output}
              </pre>
            </>
          )}
        </div>
      </Collapse>
    </div>
  );
}
