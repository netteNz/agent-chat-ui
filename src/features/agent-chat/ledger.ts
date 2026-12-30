import type { AgentTurn } from './types.ts';

/**
 * Run ledger: pure derivation of the gutter entries shown beside an agent turn.
 *
 * Everything here comes from timestamps the backend stamps on events (`at`, in server seconds)
 * and from `usage`. Turns rebuilt from history (mapItems.ts) carry no event timestamps: local ones
 * show the recorded totals only, others just the clock `time`. We never invent figures.
 */

/** Seconds between two optional timestamps; undefined if either is missing or they run backwards. */
export const secs = (a?: number, b?: number): number | undefined =>
  a != null && b != null && b >= a ? b - a : undefined;

/** 2.1s below ten seconds (one decimal), then whole seconds. */
export const fmtSecs = (s: number): string => `${s < 10 ? s.toFixed(1) : Math.round(s)}s`;

/**
 * default: quiet figure. live: a running thing (accent text). wait: blocked on the user (accent
 * text). loss: failure.
 */
export type CellTone = 'default' | 'live' | 'wait' | 'loss';

export interface LedgerCell {
  text: string;
  /** Optional second line (the token count under the total duration). */
  sub?: string;
  tone: CellTone;
}

/** Drives the rule colour and the live cursor. */
export type LedgerState = 'live' | 'done' | 'failed' | 'stopped';

export interface TurnLedger {
  /** Wall-clock label (HH:MM) the turn started; always present. */
  time: string;
  state: LedgerState;
  reasoning?: LedgerCell;
  /** Keyed by tool id. */
  tools: Record<string, LedgerCell>;
  approval?: LedgerCell;
  answer?: LedgerCell;
  /** One entry per `turn.blocks`, in the same order. */
  blocks: (LedgerCell | undefined)[];
  /** The last entry: total + tokens when finished, "Failed" / "Stopped" otherwise. */
  footer?: LedgerCell;
  /** Narrow-thread fallback: the same facts as one inline line, [time, duration?, tokens?]. */
  summary: string[];
}

const offset = (turn: AgentTurn, at?: number): string | undefined => {
  const d = secs(turn.startedAt, at);
  return d != null ? `+${fmtSecs(d)}` : undefined;
};

const cell = (text: string | undefined, tone: CellTone = 'default'): LedgerCell | undefined =>
  text ? { text, tone } : undefined;

/**
 * Derive the gutter entries for one turn.
 *
 * @param nowSec current time in seconds (Date.now()/1000). Only used for live elapsed figures on
 * running tools; callers pass a value that ticks at most once per second.
 */
export function deriveLedger(turn: AgentTurn, nowSec: number = Date.now() / 1000): TurnLedger {
  const active = turn.status === 'streaming' || turn.status === 'awaiting_approval';
  const state: LedgerState = active
    ? 'live'
    : turn.status === 'failed'
      ? 'failed'
      : turn.status === 'cancelled'
        ? 'stopped'
        : 'done';

  const tools: Record<string, LedgerCell> = {};
  for (const t of turn.tools) {
    if (t.status === 'running') {
      // A running tool shows how long it has been going, not when it began.
      const elapsed = secs(t.startedAt, nowSec);
      const c = cell(elapsed != null ? fmtSecs(elapsed) : undefined, 'live');
      if (c) tools[t.id] = c;
    } else {
      const c = cell(offset(turn, t.startedAt), t.status === 'failed' ? 'loss' : 'default');
      if (c) tools[t.id] = c;
    }
  }

  const firstPending = turn.approvals.find((a) => a.state === 'pending');
  const waiting: LedgerCell | undefined = firstPending
    ? { text: 'Waiting for you', tone: 'wait' }
    : undefined;
  const blocks = turn.blocks.map((b) => {
    switch (b.type) {
      case 'reasoning':
      case 'text':
        return cell(offset(turn, b.startedAt));
      case 'tool':
        return tools[b.id];
      case 'approval':
        return b.id === firstPending?.id ? waiting : undefined;
      default:
        return undefined;
    }
  });

  // Live: wall time of the run. Reloaded: the summed model rounds (see AgentTurn.recordedSecs).
  const total = secs(turn.startedAt, turn.endedAt) ?? turn.recordedSecs;
  const tokens = turn.usage ? turn.usage.input + turn.usage.output : undefined;
  // Over several rounds this is what was processed, not the context size: say it is a total.
  const unit = turn.rounds.length > 1 ? 'total' : 'tokens';
  const tokenText = tokens != null ? `${tokens.toLocaleString()} ${unit}` : undefined;

  let footer: LedgerCell | undefined;
  if (state === 'failed') footer = { text: 'Failed', tone: 'loss' };
  else if (state === 'stopped') footer = { text: 'Stopped', tone: 'default' };
  else if (state === 'done' && (total != null || tokenText)) {
    footer = {
      text: total != null ? fmtSecs(total) : (tokenText ?? ''),
      sub: total != null ? tokenText : undefined,
      tone: 'default',
    };
  }

  return {
    time: turn.time,
    state,
    reasoning: turn.reasoning.text ? cell(offset(turn, turn.reasoning.startedAt)) : undefined,
    tools,
    approval: waiting,
    answer: turn.text ? cell(offset(turn, turn.textStartedAt)) : undefined,
    blocks,
    footer,
    summary: [
      turn.time,
      state === 'done' && total != null ? fmtSecs(total) : undefined,
      state === 'done' ? tokenText : undefined,
      state === 'failed' ? 'Failed' : undefined,
      state === 'stopped' ? 'Stopped' : undefined,
    ].filter((s): s is string => Boolean(s)),
  };
}
