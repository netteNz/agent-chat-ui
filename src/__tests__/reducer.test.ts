import { describe, expect, it } from 'vitest';
import { mapItems } from '../features/agent-chat/runtime/mapItems.ts';
import { applyEvent, newAgentTurn } from '../features/agent-chat/state/reducer.ts';
import type { UiEvent } from '../features/agent-chat/runtime/events.ts';
import { isUntimed } from '../features/agent-chat/types.ts';

const at = (seq: number) => ({ seq, at: 100 + seq });
const fold = (events: UiEvent[]) =>
  events.reduce(applyEvent, newAgentTurn('a1', '10:00'));

describe('applyEvent', () => {
  it('appends text and reasoning deltas, and ends reasoning when text starts', () => {
    const t = fold([
      { ...at(1), type: 'reasoning_delta', delta: 'Think ' },
      { ...at(2), type: 'reasoning_delta', delta: 'hard' },
      { ...at(3), type: 'text_delta', itemId: 'm', delta: 'Hel' },
      { ...at(4), type: 'text_delta', itemId: 'm', delta: 'lo' },
    ]);
    expect(t.reasoning).toMatchObject({ text: 'Think hard', live: false });
    expect(t.text).toBe('Hello');
  });

  it('upserts tool_started by id without losing progress, and completes tools', () => {
    const t = fold([
      { ...at(1), type: 'tool_started', id: 'c1', kind: 'function', name: 'f', args: '' },
      { ...at(2), type: 'tool_completed', id: 'c1', status: 'done', output: 'ok' },
      // function_call `done` re-announces the call with final args after completion
      { ...at(3), type: 'tool_started', id: 'c1', kind: 'function', name: 'f', args: '{"a":1}' },
    ]);
    expect(t.tools).toHaveLength(1);
    expect(t.tools[0]).toMatchObject({ status: 'done', output: 'ok', args: '{"a":1}' });
  });

  it('keeps a completion that arrives without a start (mcp_call.failed)', () => {
    const t = fold([{ ...at(1), type: 'tool_completed', id: 'x', status: 'failed', error: 'boom' }]);
    expect(t.tools[0]).toMatchObject({ id: 'x', status: 'failed', error: 'boom' });
  });

  it('sums usage across function-loop rounds', () => {
    const t = fold([
      { ...at(1), type: 'usage', input: 5, output: 2 },
      { ...at(2), type: 'usage', input: 7, output: 3, reasoning: 1 },
    ]);
    expect(t.usage).toEqual({ input: 12, output: 5, reasoning: 1 });
  });

  it('awaits approval, then resumes streaming on text', () => {
    const t1 = fold([{ ...at(1), type: 'approval_required', id: 'r1', name: 'del' }]);
    expect(t1.status).toBe('awaiting_approval');
    expect(applyEvent(t1, { ...at(2), type: 'text_delta', itemId: 'm', delta: 'x' }).status).toBe('streaming');
  });

  it('failed done cancels running tools, stops reasoning and always carries an error', () => {
    const t = fold([
      { ...at(1), type: 'reasoning_delta', delta: 'x' },
      { ...at(2), type: 'tool_started', id: 'c1', kind: 'mcp', name: 'n' },
      { ...at(3), type: 'done', status: 'failed', reason: 'upstream' },
    ]);
    expect(t.status).toBe('failed');
    expect(t.reasoning.live).toBe(false);
    expect(t.tools[0]!.status).toBe('cancelled');
    expect(t.error?.message).toBe('upstream');
  });

  it('incomplete done also closes running tools (truncated response)', () => {
    const t = fold([
      { ...at(1), type: 'tool_started', id: 'c1', kind: 'mcp', name: 'n' },
      { ...at(2), type: 'done', status: 'incomplete' },
    ]);
    expect(t.status).toBe('incomplete');
    expect(t.tools[0]!.status).toBe('cancelled');
  });

  it('de-duplicates citations', () => {
    const t = fold([
      { ...at(1), type: 'citation', url: 'https://a.invalid', title: 'A' },
      { ...at(2), type: 'citation', url: 'https://a.invalid', title: 'A' },
    ]);
    expect(t.citations).toHaveLength(1);
  });
});

describe('isUntimed', () => {
  it('is true for a turn rebuilt from history', () => {
    const turns = mapItems([
      { id: 'm1', type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Hi' }] },
      { id: 'm2', type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Yo' }] },
    ]);
    const a = turns[1]!;
    if (a.role !== 'agent') throw new Error('expected agent turn');
    expect(isUntimed(a)).toBe(true);
  });

  it('is false for live turns, including ones closed client-side through done', () => {
    const live = newAgentTurn('t', '00:00');
    expect(isUntimed(live)).toBe(false); // streaming
    for (const status of ['completed', 'failed', 'cancelled'] as const) {
      const done = applyEvent(live, { type: 'done', status, seq: 1, at: 100 } as UiEvent);
      expect(isUntimed(done)).toBe(false);
    }
  });
});

describe('mapItems', () => {
  it('folds items after a user message into one agent turn, including unknown *_call items', () => {
    const turns = mapItems([
      { id: 'm1', type: 'message', role: 'user', content: [
        { type: 'input_text', text: 'Hi' },
        { type: 'input_file', file_id: 'file-1', filename: 'a.csv' },
      ] },
      { id: 'r1', type: 'reasoning', summary: [{ text: 'thinking' }] },
      { id: 'f1', type: 'function_call', call_id: 'call_1', name: 'lookup', arguments: '{}' },
      { id: 'fo1', type: 'function_call_output', call_id: 'call_1', output: '42' },
      { id: 'w1', type: 'web_search_call', status: 'completed' },
      { id: 'mc', type: 'mcp_call', server_label: 'docs', name: 'search', error: 'bad' },
      { id: 'm2', type: 'message', role: 'assistant', content: [
        { type: 'output_text', text: 'Done.', annotations: [{ type: 'url_citation', url: 'https://x.invalid', title: 'X' }] },
      ] },
    ]);
    expect(turns).toHaveLength(2);
    expect(turns[0]).toMatchObject({ role: 'user', text: 'Hi', files: [{ id: 'file-1', filename: 'a.csv' }] });
    const a = turns[1]!;
    if (a.role !== 'agent') throw new Error('expected agent turn');
    expect(a.text).toBe('Done.');
    expect(a.reasoning.text).toBe('thinking');
    expect(a.tools.map((t) => [t.name, t.kind, t.status])).toEqual([
      ['lookup', 'function', 'done'],
      ['web_search_call', 'other', 'done'],
      ['search', 'mcp', 'failed'],
    ]);
    expect(a.tools[0]!.output).toBe('42');
    expect(a.citations).toEqual([{ title: 'X', url: 'https://x.invalid' }]);
  });

  it('takes approval decisions from mcp_approval_response and never assumes approval', () => {
    const turns = mapItems([
      { id: 'm1', type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Go' }] },
      { id: 'ap1', type: 'mcp_approval_request', name: 'send', server_label: 'mail', arguments: '{}' },
      { id: 'ap2', type: 'mcp_approval_request', name: 'delete', server_label: 'mail', arguments: '{}' },
      { id: 'ap3', type: 'mcp_approval_request', name: 'list', server_label: 'mail', arguments: '{}' },
      { id: 'ar1', type: 'mcp_approval_response', approval_request_id: 'ap1', approve: true },
      { id: 'ar2', type: 'mcp_approval_response', approval_request_id: 'ap2', approve: false },
    ]);
    const a = turns[1]!;
    if (a.role !== 'agent') throw new Error('expected agent turn');
    expect(a.approvals.map((x) => [x.id, x.state])).toEqual([
      ['ap1', 'approved'],
      ['ap2', 'denied'],
      ['ap3', 'unknown'],
    ]);
  });
});
