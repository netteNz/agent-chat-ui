import { describe, expect, it } from 'vitest';
import { deriveLedger, fmtSecs, secs } from '../features/agent-chat/ledger.ts';
import { newAgentTurn } from '../features/agent-chat/state/reducer.ts';
import type { AgentTurn } from '../features/agent-chat/types.ts';

const T0 = 1_700_000_000;

function turn(over: Partial<AgentTurn> = {}): AgentTurn {
  return { ...newAgentTurn('a1', '14:02'), ...over };
}

describe('secs / fmtSecs', () => {
  it('returns undefined for missing or backwards ranges', () => {
    expect(secs(undefined, 5)).toBeUndefined();
    expect(secs(5, 4)).toBeUndefined();
    expect(secs(1, 3.5)).toBe(2.5);
  });
  it('uses one decimal under 10s and whole seconds above', () => {
    expect(fmtSecs(2.14)).toBe('2.1s');
    expect(fmtSecs(12.4)).toBe('12s');
  });
});

describe('deriveLedger', () => {
  it('live turn: running tool shows elapsed, finished tool shows offset, no footer', () => {
    const l = deriveLedger(
      turn({
        status: 'streaming',
        startedAt: T0,
        reasoning: { text: 'thinking', live: false, startedAt: T0, endedAt: T0 + 2 },
        tools: [
          { id: 't1', kind: 'function', name: 'search', status: 'done', startedAt: T0 + 2.1, endedAt: T0 + 3 },
          { id: 't2', kind: 'function', name: 'prices', status: 'running', startedAt: T0 + 3.4 },
        ],
      }),
      T0 + 5.9,
    );
    expect(l.state).toBe('live');
    expect(l.tools.t1).toEqual({ text: '+2.1s', tone: 'default' });
    expect(l.tools.t2).toEqual({ text: '2.5s', tone: 'live' });
    expect(l.footer).toBeUndefined();
    expect(l.reasoning?.text).toBe('+0.0s');
  });

  it('completed turn: offsets, total duration and token count in the footer', () => {
    const l = deriveLedger(
      turn({
        status: 'completed',
        startedAt: T0,
        endedAt: T0 + 6.8,
        text: 'answer',
        textStartedAt: T0 + 4,
        usage: { input: 1000, output: 240 },
      }),
    );
    expect(l.state).toBe('done');
    expect(l.answer?.text).toBe('+4.0s');
    expect(l.footer).toEqual({ text: '6.8s', sub: '1,240 tokens', tone: 'default' });
    expect(l.summary).toEqual(['14:02', '6.8s', '1,240 tokens']);
  });

  it('failed turn: loss-toned "Failed" footer and loss tool entry', () => {
    const l = deriveLedger(
      turn({
        status: 'failed',
        startedAt: T0,
        endedAt: T0 + 3,
        tools: [{ id: 't1', kind: 'function', name: 'x', status: 'failed', startedAt: T0 + 1, endedAt: T0 + 3 }],
      }),
    );
    expect(l.state).toBe('failed');
    expect(l.footer).toEqual({ text: 'Failed', tone: 'loss' });
    expect(l.tools.t1?.tone).toBe('loss');
  });

  it('cancelled turn reads "Stopped"; a pending approval reads "Waiting for you"', () => {
    expect(deriveLedger(turn({ status: 'cancelled' })).footer?.text).toBe('Stopped');
    const waiting = deriveLedger(
      turn({
        status: 'awaiting_approval',
        approvals: [{ id: 'ap1', name: 'send', state: 'pending' }],
      }),
    );
    expect(waiting.approval).toEqual({ text: 'Waiting for you', tone: 'wait' });
    expect(waiting.state).toBe('live');
  });

  it('reloaded history (no timestamps, no usage) yields only the time; nothing is invented', () => {
    const l = deriveLedger(
      turn({
        status: 'completed',
        text: 'old answer',
        tools: [{ id: 't1', kind: 'function', name: 'x', status: 'done' }],
        reasoning: { text: 'r', live: false },
      }),
    );
    expect(l.time).toBe('14:02');
    expect(l.reasoning).toBeUndefined();
    expect(l.tools).toEqual({});
    expect(l.answer).toBeUndefined();
    expect(l.footer).toBeUndefined();
    expect(l.summary).toEqual(['14:02']);
  });
});
