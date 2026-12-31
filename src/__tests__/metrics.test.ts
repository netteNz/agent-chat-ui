import { describe, expect, it } from 'vitest';
import { deriveLedger } from '../features/agent-chat/ledger.ts';
import { contextUsed, fmtMs, turnSpeed } from '../features/agent-chat/metrics.ts';
import { applyEvent, newAgentTurn } from '../features/agent-chat/state/reducer.ts';
import type { UiEvent } from '../features/agent-chat/runtime/events.ts';
import type { AgentTurn } from '../features/agent-chat/types.ts';
import type { DraftEvent } from './fakeRuntime.ts';

/** Fold events stamped at explicit times (seconds). */
const fold = (events: [number, DraftEvent][]): AgentTurn =>
  events.reduce<AgentTurn>(
    (t, [at, e], i) => applyEvent(t, { ...e, seq: i + 1, at } as UiEvent),
    newAgentTurn('a1', '10:00'),
  );

const usage = (input: number, output: number, genMs?: number): DraftEvent => ({
  type: 'usage', input, output, genMs,
});
const done: DraftEvent = { type: 'done', status: 'completed' };
const text = (delta: string): DraftEvent => ({ type: 'text_delta', itemId: 'm', delta });
const think: DraftEvent = { type: 'reasoning_delta', delta: 'hm' };

describe('turnSpeed', () => {
  it('uses decode time, not answer time, when the model thinks first', () => {
    const t = fold([[0, think], [7.6, text('a')], [8, usage(100, 1000, 8000)], [8, done]]);
    expect(turnSpeed(t)!.toFixed(1)).toBe('125.0');
  });

  it('adds up rounds and ignores the tool time between them', () => {
    const t = fold([
      [0, think],
      [2, { type: 'tool_started', id: 'c', kind: 'function', name: 'f' }],
      [2, usage(1000, 200, 2000)],
      [60, { type: 'tool_completed', id: 'c', status: 'done' }],
      [61, text('a')],
      [62, usage(1300, 100, 1000)],
      // A round without a decode time counts toward neither sum.
      [63, usage(1400, 999)],
      [63, done],
    ]);
    expect(turnSpeed(t)).toBeCloseTo(100);
    expect(contextUsed(t)).toBe(2399);
    expect(t.usage).toMatchObject({ input: 3700, output: 1299 });
  });

  it('falls back to our own stamps for one round without tools', () => {
    const t = fold([[0, { type: 'run_started', responseId: 'r', conversationId: 'c' }], [3, think], [4, text('a')], [5, usage(10, 100)], [5, done]]);
    expect(turnSpeed(t)).toBeCloseTo(50);
  });

  it('gives nothing when it cannot know', () => {
    const tool = fold([
      [0, { type: 'tool_started', id: 'c', kind: 'function', name: 'f' }],
      [1, text('a')], [2, usage(10, 100)], [2, done],
    ]);
    const twoRounds = fold([[0, text('a')], [1, usage(10, 100)], [2, usage(20, 100)], [2, done]]);
    const stillRunning = fold([[0, text('a')], [1, usage(10, 100)]]);
    const noDelta = fold([[1, usage(10, 100)], [2, done]]);
    const failed = fold([[0, text('a')], [1, usage(10, 100)], [2, { type: 'done', status: 'failed' }]]);
    for (const t of [tool, twoRounds, stillRunning, noDelta, failed, newAgentTurn('a', '')]) {
      expect(turnSpeed(t)).toBeUndefined();
    }
  });

  it('keeps per-round figures, with nulls left blank', () => {
    const t = fold([[0, { type: 'usage', input: 1, output: 2, reasoning: null, genMs: null, ttftMs: 455, cached: 0 }]]);
    expect(t.rounds).toEqual([{ usage: { input: 1, output: 2, ttftMs: 455, cached: 0 } }]);
    expect(t.usage?.reasoning).toBeUndefined();
    expect([fmtMs(455), fmtMs(1234), fmtMs(undefined)]).toEqual(['455ms', '1.2s', '—']);
  });

  it('labels a multi-round token figure as a total', () => {
    const t = fold([[0, usage(1000, 100)], [1, usage(1100, 100)], [2, done]]);
    expect(deriveLedger(t).footer?.sub).toBe('2,300 total');
  });
});
