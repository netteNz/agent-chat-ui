import React from 'react';
import { Collapse } from '../core/Collapse.tsx';
import { Icon } from '../core/Icon.tsx';

export interface ThinkingBlockProps {
  /** Streaming: spinner + auto-expanded; collapses when live turns false. */
  live?: boolean;
  /** e.g. "6s" → "Thought for 6s". Omitted (reloaded turns) → "Thought". */
  duration?: string;
  children?: React.ReactNode;
  defaultOpen?: boolean;
  /** Optional controlled open state. */
  open?: boolean;
  onToggle?: (nextOpen: boolean) => void;
}

export function ThinkingBlock({
  live = false,
  duration,
  children,
  defaultOpen,
  open,
  onToggle,
}: ThinkingBlockProps) {
  const [internalOpen, setInternalOpen] = React.useState<boolean>(defaultOpen ?? live);

  // Auto-collapse once streaming reasoning finishes when uncontrolled and no defaultOpen override was provided.
  React.useEffect(() => {
    if (open === undefined && defaultOpen == null) {
      setInternalOpen(live);
    }
  }, [live, defaultOpen, open]);

  const isOpen = open ?? internalOpen;

  const handleToggle = () => {
    const next = !isOpen;
    onToggle?.(next);
    if (open === undefined) {
      setInternalOpen(next);
    }
  };

  return (
    <div>
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={isOpen}
        className="inline-flex items-center gap-[6px] bg-transparent border-0 py-[2px] px-0 text-text-muted hover:text-fg-1 font-sans text-ui cursor-pointer transition-colors duration-(--dur-fast)"
      >
        {live ? (
          <Icon name="loader-circle" size={14} spin color="var(--accent)" />
        ) : (
          <Icon name="brain" size={14} />
        )}
        <span>{live ? 'Thinking' : duration ? `Thought for ${duration}` : 'Thought'}</span>
        <Icon
          name="chevron-right"
          size={14}
          style={{
            transform: isOpen ? 'rotate(90deg)' : 'none',
            transition: 'transform var(--dur-fast)',
          }}
        />
      </button>
      <Collapse open={isOpen}>
        <div className="mt-2 py-[2px] pl-[14px] border-l border-border text-ui leading-[1.6] text-text-muted [text-wrap:pretty]">
          {children}
        </div>
      </Collapse>
    </div>
  );
}
