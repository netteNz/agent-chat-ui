import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createMockRuntime } from '../dev/mockRuntime.ts';
import { AgentChat } from '../features/agent-chat/AgentChat.tsx';
import { mapItems } from '../features/agent-chat/runtime/mapItems.ts';
import { applyEvent, newAgentTurn } from '../features/agent-chat/state/reducer.ts';
import type { AgentTurn, TurnBlock } from '../features/agent-chat/types.ts';
import { createFakeRuntime } from './fakeRuntime.ts';
import { agentOf, fold, localRunEvents, localRunItems } from './localRun.ts';

/** Blocks reduced to what both views must agree on. */
const shape = (t: AgentTurn) =>
  t.blocks.map((b: TurnBlock) =>
    b.type === 'reasoning' || b.type === 'text'
      ? `${b.type}:${b.text}`
      : b.type === 'consent'
        ? 'consent'
        : `${b.type}:${b.id}`,
  );

const ORDER = [
  'reasoning:Look at the file.',
  'tool:call_read',
  'reasoning:Patch it.',
  'tool:call_patch',
  'approval:apr_1',
  'tool:call_test',
  'text:Fixed.',
];

describe('step order', () => {
  it('keeps the order things happened in, live', () => {
    const t = fold(localRunEvents());
    expect(shape(t)).toEqual(ORDER);
    expect(t.text).toBe('Fixed.');
    expect(t.reasoning.text).toBe('Look at the file.\n\nPatch it.');
    expect(t.tools.map((x) => x.id)).toEqual(['call_read', 'call_patch', 'call_test']);
    const [first, , second] = t.blocks as Extract<TurnBlock, { type: 'reasoning' }>[];
    expect(first).toMatchObject({ live: false, startedAt: expect.any(Number), endedAt: expect.any(Number) });
    expect(second).toMatchObject({ live: false, endedAt: expect.any(Number) });
  });

  it('gives the reloaded view of the same run the same order', () => {
    const t = agentOf(mapItems(localRunItems()));
    expect(shape(t)).toEqual(ORDER);
    expect(t.tools[2]).toMatchObject({ kind: 'mcp', server: 'workspace', status: 'done' });
    // The request's private fields reach neither the card nor the tool.
    expect(JSON.stringify(t)).not.toMatch(/digest_secret|workspace_digest|call_id/);
  });

  it('orders two cards of one round before their tools, as live does', () => {
    const request = (n: number) => ({
      id: `apr_${n}`, type: 'mcp_approval_request', name: 'run_tests', call_id: `c${n}`, arguments: '{}',
    });
    const t = agentOf(
      mapItems([
        { id: 'f1', type: 'function_call', call_id: 'c1', name: 'run_tests' },
        { id: 'f2', type: 'function_call', call_id: 'c2', name: 'run_tests' },
        request(1),
        request(2),
      ]),
    );
    expect(shape(t)).toEqual(['approval:apr_1', 'approval:apr_2', 'tool:c1', 'tool:c2']);
  });

  it('does not add a second block when a tool or approval is announced again', () => {
    const t = fold([
      { type: 'tool_started', id: 'c1', kind: 'function', name: 'f' },
      { type: 'text_delta', itemId: 'm', delta: 'a' },
      { type: 'tool_started', id: 'c1', kind: 'function', name: 'f', args: '{}' },
      { type: 'tool_completed', id: 'c1', status: 'done' },
      { type: 'approval_required', id: 'r1', name: 'x' },
      { type: 'approval_required', id: 'r1', name: 'x' },
    ]);
    expect(shape(t)).toEqual(['tool:c1', 'text:a', 'approval:r1']);
  });

  it('separates text split by a tool with a paragraph break, and leaves a segment untouched', () => {
    const t = fold([
      { type: 'text_delta', itemId: 'm1', delta: 'Let me ' },
      { type: 'text_delta', itemId: 'm1', delta: 'look.\n' },
      { type: 'tool_started', id: 'c1', kind: 'function', name: 'f' },
      { type: 'text_delta', itemId: 'm2', delta: 'Found it.' },
    ]);
    expect(shape(t)).toEqual(['text:Let me look.\n', 'tool:c1', 'text:Found it.']);
    expect(t.text).toBe('Let me look.\n\n\nFound it.');
  });

  it('lets only the latest reasoning segment be live', () => {
    let t = fold([
      { type: 'reasoning_delta', delta: 'one' },
      { type: 'tool_started', id: 'c1', kind: 'function', name: 'f' },
    ]);
    expect(t.reasoning.live).toBe(false);
    t = applyEvent(t, { type: 'reasoning_delta', delta: 'two', seq: 9, at: 200 });
    expect(t.blocks.map((b) => (b.type === 'reasoning' ? b.live : null))).toEqual([false, null, true]);
  });

  it('merges adjacent reasoning parts into one segment, live and reloaded', () => {
    const live = fold([
      { type: 'reasoning_delta', delta: 'a' },
      { type: 'reasoning_done' },
      { type: 'reasoning_delta', delta: 'b' },
    ]);
    expect(live.blocks).toHaveLength(1);
    const reloaded = agentOf(
      mapItems([
        { id: 'r1', type: 'reasoning', summary: [{ text: 'a' }] },
        { id: 'r2', type: 'reasoning', summary: [{ text: 'b' }] },
      ]),
    );
    expect(reloaded.blocks).toHaveLength(1);
  });

  it('starts a turn with no blocks', () => {
    expect(newAgentTurn('a', '').blocks).toEqual([]);
  });

  it('renders the thread in block order', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await screen.findByRole('heading', { name: 'Test Agent' });
    await user.type(screen.getByPlaceholderText(/^Message the agent/), 'Fix it{Enter}');
    await waitFor(() => expect(fake.runs[0]?.handlers).toBeTruthy());
    act(() => {
      fake.lastRun().emit(...localRunEvents());
      fake.lastRun().finish();
    });
    const answer = await within(screen.getByRole('main')).findByText('Fixed.');
    const article = answer.closest('article')!;
    const steps = within(article).getAllByText(/^(Thought for .*|read_file|patch_file|run_tests|Fixed\.)$/);
    expect(steps.map((e) => e.textContent?.replace(/ for .*/, ''))).toEqual([
      'Thought', 'read_file', 'Thought', 'patch_file', 'run_tests', 'run_tests', 'Fixed.',
    ]);
  });

  it('shows no empty row for the bare line breaks a model sends before a tool call', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await screen.findByRole('heading', { name: 'Test Agent' });
    await user.type(screen.getByPlaceholderText(/^Message the agent/), 'Go{Enter}');
    await waitFor(() => expect(fake.runs[0]?.handlers).toBeTruthy());
    act(() => fake.lastRun().emit({ type: 'tool_started', id: 'c1', kind: 'function', name: 'read_file' }));
    const article = (await screen.findByText('read_file')).closest('article')!;
    const rows = () => article.querySelectorAll('.grid > div:last-child').length;
    const before = rows();
    act(() =>
      fake.lastRun().emit(
        { type: 'text_delta', itemId: 'm1', delta: '\n\n' },
        { type: 'tool_completed', id: 'c1', status: 'done', output: 'ok' },
      ),
    );
    expect(rows()).toBe(before);
    act(() => fake.lastRun().emit({ type: 'text_delta', itemId: 'm2', delta: 'Done.' }));
    expect(rows()).toBe(before + 1);
  });
});

describe('dev mock', () => {
  it('plays the local multi-round scenario in order', async () => {
    vi.useFakeTimers();
    try {
      const runtime = createMockRuntime();
      const { runId } = await runtime.startTurn('conv_local_x', 'local run', []);
      let turn = newAgentTurn('a', '');
      runtime.events(runId, 0, { onEvent: (e) => (turn = applyEvent(turn, e)), onEnd: () => {}, onError: () => {} });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(turn.status).toBe('awaiting_approval');
      await runtime.approve(runId, 'apr_1', true);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(turn.status).toBe('completed');
      expect(turn.blocks.map((b) => b.type)).toEqual(['reasoning', 'tool', 'reasoning', 'tool', 'approval', 'tool', 'text']);
      expect(turn.rounds).toHaveLength(4);
    } finally {
      vi.useRealTimers();
    }
  });
});
