import React from 'react';
import { Collapse } from '../core/Collapse.tsx';
import { Icon } from '../core/Icon.tsx';
import { Button } from '../core/Button.tsx';

export interface ToolCall {
  id?: string;
  /** Tool name, rendered mono: run_sql, read_file, create_artifact… */
  name: string;
  /** What it acted on: "fct_orders ⋈ dim_accounts". */
  target?: string;
  /** Result summary: "6 rows · 48.2 MB". */
  summary?: string;
  duration?: string;
  status?: 'running' | 'done' | 'failed' | 'cancelled';
  /** Error text when status is 'failed'. */
  error?: string;
  input?: string;
  output?: string;
}

export interface ToolCallGroupProps {
  calls: ToolCall[];
  /** Shows an "Open in trace" link inside each expanded row. */
  onOpenTrace?: (call: ToolCall) => void;
  /** Optional controlled map of expanded tool-call IDs. */
  expandedIds?: Record<string, boolean>;
  onToggleCall?: (callKey: string, nextOpen: boolean) => void;
}

function CodeBox({ title, children }: { title: string; children: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] tracking-[0.08em] uppercase font-semibold text-text-label">
        {title}
      </span>
      <pre className="m-0 px-3 py-[10px] bg-surface-code border border-rule rounded-md font-mono text-[12px] leading-[1.6] text-fg-3 whitespace-pre-wrap max-h-[220px] overflow-auto">
        {children}
      </pre>
    </div>
  );
}

export interface ToolCallRowProps {
  call: ToolCall;
  callKey: string;
  first: boolean;
  controlledOpen?: boolean;
  onToggleControlled?: (callKey: string, nextOpen: boolean) => void;
  onOpenTrace?: (call: ToolCall) => void;
}

export function ToolCallRow({
  call,
  callKey,
  first,
  controlledOpen,
  onToggleControlled,
  onOpenTrace,
}: ToolCallRowProps) {
  const [internalOpen, setInternalOpen] = React.useState(false);
  const open = controlledOpen ?? internalOpen;
  const st = call.status || 'done';
  // Only animate the check for rows that were seen running; history rows that
  // mount already-done shouldn't animate on load.
  const [wasRunning, setWasRunning] = React.useState(st === 'running');
  if (st === 'running' && !wasRunning) setWasRunning(true);

  const handleToggle = () => {
    const next = !open;
    onToggleControlled?.(callKey, next);
    if (controlledOpen === undefined) {
      setInternalOpen(next);
    }
  };

  const statusText =
    st === 'running'
      ? 'Running…'
      : st === 'cancelled'
        ? 'Cancelled'
        : st === 'failed'
          ? 'Failed'
          : [call.summary, call.duration].filter(Boolean).join(' · ');

  return (
    <div className={['relative', first ? 'border-t-0' : 'border-t border-rule'].join(' ')}>
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={open}
        className={[
          'focus-inset w-full flex items-center gap-[10px] px-[10px] py-2 border-0 text-inherit font-sans cursor-pointer text-left min-w-0 transition-colors duration-150',
          open ? 'bg-surface-raised' : 'bg-transparent hover:bg-surface-hover',
        ].join(' ')}
      >
        {st === 'running' ? (
          <Icon name="loader-circle" size={14} spin color="var(--accent)" />
        ) : st === 'cancelled' ? (
          <Icon name="x" size={14} color="var(--accent-text)" />
        ) : st === 'failed' ? (
          <Icon name="triangle-alert" size={14} color="var(--accent-text)" />
        ) : (
          <span
            className={[
              'inline-flex',
              // Draw the check stroke (dasharray matches lucide's 24-unit viewBox).
              wasRunning ? '[&_path]:[stroke-dasharray:24] [&_path]:animate-ds-draw' : '',
            ].join(' ')}
          >
            <Icon name="check" size={14} color="var(--text-muted)" />
          </span>
        )}
        <span className="font-mono text-[12.5px] text-fg-1 whitespace-nowrap">
          {call.name}
        </span>
        <span className="flex-1 min-w-0 text-[12.5px] text-text-muted truncate">
          {call.target}
        </span>
        <span className="text-[12px] text-text-label whitespace-nowrap tabular-nums">
          {statusText}
        </span>
        <Icon
          name="chevron-right"
          size={14}
          color="var(--text-faint)"
          style={{
            transform: open ? 'rotate(90deg)' : 'none',
            transition: 'transform var(--dur-fast)',
          }}
        />
      </button>
      <Collapse open={open}>
        <div className="pt-1 pr-[10px] pb-3 pl-[34px] flex flex-col gap-[10px] bg-surface-raised">
          {call.input && <CodeBox title="Input">{call.input}</CodeBox>}
          {call.error && <CodeBox title="Error">{call.error}</CodeBox>}
          {call.output && <CodeBox title="Output">{call.output}</CodeBox>}
          {onOpenTrace && (
            <Button
              variant="link"
              size="sm"
              iconRight="arrow-right"
              onClick={() => onOpenTrace(call)}
              style={{ alignSelf: 'flex-start' }}
            >
              Open in trace
            </Button>
          )}
        </div>
      </Collapse>
      {st === 'running' && (
        // 2px indeterminate bar on the row's bottom edge; clipped by the track.
        <span
          aria-hidden="true"
          className="absolute left-0 right-0 bottom-0 h-[2px] overflow-hidden pointer-events-none"
        >
          <span className="ds-indeterminate-bar block h-full w-[30%] bg-accent animate-ds-indeterminate" />
        </span>
      )}
    </div>
  );
}

export function ToolCallGroup({
  calls,
  onOpenTrace,
  expandedIds,
  onToggleCall,
}: ToolCallGroupProps) {
  const running = calls.some((c) => c.status === 'running');
  return (
    <div className="border border-rule rounded-lg overflow-hidden bg-surface-pane flex flex-col">
      <div className="flex items-center gap-2 px-[10px] py-[7px] border-b border-rule text-[11px] tracking-[0.08em] uppercase font-semibold text-text-label">
        <Icon name="wrench" size={12} />
        <span>
          {calls.length} {calls.length === 1 ? 'step' : 'steps'}
          {running ? ' · running' : ''}
        </span>
      </div>
      {calls.map((c, i) => {
        const key = c.id || String(i);
        return (
          <ToolCallRow
            key={key}
            callKey={key}
            call={c}
            first={i === 0}
            controlledOpen={expandedIds ? !!expandedIds[key] : undefined}
            onToggleControlled={onToggleCall}
            onOpenTrace={onOpenTrace}
          />
        );
      })}
    </div>
  );
}
