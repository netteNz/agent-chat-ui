import React from 'react';

/*
 * Run ledger gutter: each agent turn is a stack of grid rows, [88px gutter | content]. The gutter
 * entry for a block sits on the same row as the block, so figures line up without any measuring.
 * A 1px vertical rule is the left border of every content cell (contiguous rows join up), and a
 * short accent segment at its foot marks a response that is still streaming.
 *
 * Presentation only: the figures come from features/agent-chat/ledger.ts.
 */

export type LedgerTone = 'default' | 'live' | 'wait' | 'loss';

const TONE_CLASS: Record<LedgerTone, string> = {
  default: 'text-fg-5',
  // Accent is reserved for primary action and live state: a running tool or a wait on the user.
  live: 'text-accent-text',
  wait: 'text-accent-text',
  loss: 'text-loss',
};

// ---- layout ----------------------------------------------------------------------------------

const RULE_VAR: Record<'normal' | 'loss', string> = {
  normal: '[--ledger-rule:var(--rule)]',
  loss: '[--ledger-rule:var(--loss)]',
};

export function TurnGrid({
  failed = false,
  children,
}: {
  /** A failed turn paints its rule in --loss. */
  failed?: boolean;
  children: React.ReactNode;
}) {
  return <div className={['flex flex-col', RULE_VAR[failed ? 'loss' : 'normal']].join(' ')}>{children}</div>;
}

export interface GutterCell {
  text: string;
  sub?: string;
  tone: LedgerTone;
}

/** One ledger row. In narrow mode the gutter disappears and the content stands alone. */
export function LedgerRow({
  cell,
  narrow = false,
  cursor = false,
  children,
}: {
  cell?: GutterCell;
  narrow?: boolean;
  /** Draw the live cursor on the rule at the bottom of this row. */
  cursor?: boolean;
  children?: React.ReactNode;
}) {
  if (narrow) return <div className="py-[6px] min-w-0">{children}</div>;
  return (
    // 88px fits "12,345 tokens" on one line at text-meta; nowrap keeps figures from breaking.
    <div className="grid grid-cols-[88px_minmax(0,1fr)]">
      <div
        className={[
          'pr-3 pt-[7px] text-right text-meta leading-[1.45] tabular-nums whitespace-nowrap',
          TONE_CLASS[cell?.tone ?? 'default'],
        ].join(' ')}
      >
        {cell && (
          <>
            <div>{cell.text}</div>
            {cell.sub && <div>{cell.sub}</div>}
          </>
        )}
      </div>
      <div className="relative min-w-0 pl-4 py-[6px] border-l border-[color:var(--ledger-rule)]">
        {children}
        {cursor && <LedgerCursor />}
      </div>
    </div>
  );
}

/** Live cursor: a 2px accent segment at the foot of the rule. Breathes via opacity only. */
export function LedgerCursor() {
  return (
    <span
      aria-hidden="true"
      data-ledger-cursor
      className="ledger-cursor absolute -left-px bottom-0 h-6 w-[2px] bg-accent animate-ds-breathe"
    />
  );
}

/** Narrow-mode replacement for the gutter: time, duration and tokens as one spaced line. */
export function LedgerInline({ items }: { items: string[] }) {
  return (
    <div className="flex flex-wrap gap-x-3 text-meta tabular-nums text-fg-5">
      {items.map((s) => (
        <span key={s}>{s}</span>
      ))}
    </div>
  );
}
