import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApprovalRequest } from '../components/chat/ApprovalRequest.tsx';
import { AgentChat } from '../features/agent-chat/AgentChat.tsx';
import { deriveLedger } from '../features/agent-chat/ledger.ts';
import { turnSpeed, contextUsed } from '../features/agent-chat/metrics.ts';
import { createHttpRuntime } from '../features/agent-chat/runtime/adapter.ts';
import type { RawItem } from '../features/agent-chat/runtime/api.ts';
import { mapItems } from '../features/agent-chat/runtime/mapItems.ts';
import { isUntimed } from '../features/agent-chat/types.ts';
import { createFakeRuntime, type DraftEvent } from './fakeRuntime.ts';
import { agentOf, fold } from './localRun.ts';

const user0: RawItem = { id: 'u', type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Hi' }] };
const answer: RawItem = { id: 'm', type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Done.' }] };
const stats = (id: string, finish: string, output: number, genMs: number, start = 100): RawItem => ({
  id, type: 'round_stats', response_id: id, finish_reason: finish, started_at: start, ended_at: start + 3,
  usage: { input: 1000, output, reasoning: null, genMs, promptMs: 5, ttftMs: 455, cached: 0 },
});
const call = (id: string): RawItem => ({ id: `fc_${id}`, type: 'function_call', call_id: id, name: id, arguments: '{}' });
const out = (id: string, output: string): RawItem => ({ id: `o_${id}`, type: 'function_call_output', call_id: id, output });

async function openChat(items: RawItem[]) {
  const user = userEvent.setup();
  const fake = createFakeRuntime({
    conversations: [{ id: 'conv_local_1', title: 'Old chat', createdAt: Date.now() / 1000 }],
    threads: { conv_local_1: mapItems(items) },
  });
  render(<AgentChat runtime={fake.runtime} />);
  await user.click(await screen.findByRole('button', { name: /Old chat/ }));
  const main = within(screen.getByRole('main'));
  await main.findByText('Hi');
  return { user, main };
}

const NO_ANSWER = 'The model finished without an answer';
const LIMIT = 'Stopped at the output token limit';

describe('round_stats on reload', () => {
  it('restores usage, speed and model time without inventing a timeline', () => {
    const t = agentOf(mapItems([user0, stats('r1', 'tool_calls', 200, 2000), answer, stats('r2', 'stop', 100, 1000, 500)]));
    expect(t.usage).toEqual({ input: 2000, output: 300 });
    expect(t.rounds.map((r) => r.finishReason)).toEqual(['tool_calls', 'stop']);
    expect(turnSpeed(t)).toBeCloseTo(100);
    expect(contextUsed(t)).toBe(1100);
    // The 397 s between the rounds (tools, approval) is not counted.
    expect(t.recordedSecs).toBe(6);
    expect(t.startedAt).toBeUndefined();
    expect(isUntimed(t)).toBe(true);
    expect(deriveLedger(t).footer).toEqual({ text: '6.0s', sub: '2,300 total', tone: 'default' });
  });

  it('keeps a round whose server sent no usage', () => {
    const t = agentOf(mapItems([{ id: 'r', type: 'round_stats', finish_reason: null, started_at: 1, ended_at: 2 }]));
    expect(t.rounds).toHaveLength(1);
    expect(t.usage).toBeUndefined();
    expect(turnSpeed(t)).toBeUndefined();
    expect(contextUsed(t)).toBeUndefined();
  });

  it('shows the figures in the Trace tab and drops the "not kept" text', async () => {
    const { user } = await openChat([user0, answer, stats('r1', 'stop', 200, 2000)]);
    await user.click(within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('button', { name: 'Trace' }));
    const inspector = within(screen.getByLabelText('Inspector'));
    expect(inspector.getByText('Speed').nextElementSibling).toHaveTextContent('100.0 tok/s');
    expect(inspector.getByText('Model time').nextElementSibling).toHaveTextContent('3.0s');
    expect(inspector.getByText('Context used').nextElementSibling).toHaveTextContent('1,200');
    expect(inspector.queryByText(/aren't kept/)).not.toBeInTheDocument();
  });
});

describe('tools on reload', () => {
  it('marks error outputs failed and unanswered calls cancelled', () => {
    const t = agentOf(
      mapItems([
        call('bad'), out('bad', '{"error": "denied by user"}'),
        call('red'), out('red', '{"ok": false}'),
        call('both'), out('both', '{"error": "x", "rows": []}'),
        call('text'), out('text', 'plain'),
        call('lost'),
      ]),
    );
    expect(t.tools.map((x) => [x.id, x.status, x.error])).toEqual([
      ['bad', 'failed', 'denied by user'],
      ['red', 'done', undefined],
      ['both', 'done', undefined],
      ['text', 'done', undefined],
      ['lost', 'cancelled', undefined],
    ]);
  });
});

describe('stop notices', () => {
  it('says when a reloaded turn hit the token limit, and does not call it completed', async () => {
    const items = [user0, answer, stats('r1', 'length', 10, 100)];
    expect(agentOf(mapItems(items)).status).toBe('incomplete');
    const { main } = await openChat(items);
    expect(main.getByText(LIMIT)).toBeInTheDocument();
  });

  it('says when a reloaded round produced no answer', async () => {
    const { main } = await openChat([user0, stats('r1', 'stop', 10, 100)]);
    expect(main.getByText(NO_ANSWER)).toBeInTheDocument();
  });

  it.each([
    ['history without round stats', [{ id: 'r', type: 'reasoning', summary: [{ text: 'hm' }] }]],
    ['a run that stopped after asking for tools', [call('a'), stats('r1', 'tool_calls', 1, 1), out('a', 'ok')]],
    ['a cancelled tool', [call('a'), stats('r1', 'stop', 1, 1)]],
  ])('stays quiet for %s', async (_name, items) => {
    const { main } = await openChat([user0, ...(items as RawItem[])]);
    expect(main.queryByText(NO_ANSWER)).not.toBeInTheDocument();
  });

  async function live(...events: DraftEvent[]) {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await screen.findByRole('heading', { name: 'Test Agent' });
    await user.type(screen.getByPlaceholderText(/^Message the agent/), 'Go{Enter}');
    await waitFor(() => expect(fake.runs[0]?.handlers).toBeTruthy());
    act(() => fake.lastRun().emit(...events));
    return within(screen.getByRole('main'));
  }

  it('shows the token limit for a live run, and the generic notice otherwise', async () => {
    const main = await live({ type: 'done', status: 'incomplete', reason: 'max_output_tokens' });
    expect(main.getByText(LIMIT)).toBeInTheDocument();
    expect(fold([{ type: 'done', status: 'incomplete', reason: 'other' }]).stopReason).toBe('other');
  });

  it('shows the empty-answer notice for a completed live run', async () => {
    const main = await live({ type: 'done', status: 'completed' });
    expect(main.getByText(NO_ANSWER)).toBeInTheDocument();
  });

  it('lets a consent request explain the silence', async () => {
    const main = await live(
      { type: 'consent_required', url: 'https://x.invalid' },
      { type: 'done', status: 'completed' },
    );
    expect(main.queryByText(NO_ANSWER)).not.toBeInTheDocument();
  });
});

describe('approval card for run_tests', () => {
  const card = (args: unknown) =>
    render(<ApprovalRequest name="run_tests" state="pending" args={args} onResolve={() => {}} />);

  it('lists the command and every changed file without opening anything', () => {
    card(JSON.stringify({ command: 'python -I -m pytest', changed_files: ['a.py', 'b/c.py'], call_id: 'call_x', workspace_digest: 'abc' }));
    expect(screen.getByText('python -I -m pytest')).toBeVisible();
    const files = within(screen.getByRole('list', { name: 'Changed files' })).getAllByRole('listitem');
    expect(files.map((f) => f.textContent)).toEqual(['a.py', 'b/c.py']);
    expect(screen.getByRole('group').textContent).not.toMatch(/call_x|abc|call_id|digest/);
  });

  it('says so when no files changed', () => {
    card(JSON.stringify({ command: 'pytest', changed_files: [] }));
    expect(screen.getByText('No files changed')).toBeVisible();
  });

  it('shows other arguments as they are', () => {
    card('{"to": "pm@example.com"}');
    expect(screen.getByText('{"to": "pm@example.com"}')).toBeInTheDocument();
  });
});

describe('loadThread paging', () => {
  afterEach(() => vi.unstubAllGlobals());

  const serve = (pages: { items: RawItem[]; hasMore: boolean; next: string | null }[]) => {
    let i = 0;
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json(pages[Math.min(i++, pages.length - 1)]));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('follows the cursor over several pages', async () => {
    const fetchMock = serve([
      { items: [user0], hasMore: true, next: 'u' },
      { items: [call('a')], hasMore: true, next: 'fc a' },
      { items: [out('a', 'ok'), answer], hasMore: false, next: 'm' },
    ]);
    const turns = await createHttpRuntime().loadThread('c1');
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      '/api/conversations/c1/items',
      '/api/conversations/c1/items?after=u',
      '/api/conversations/c1/items?after=fc%20a',
    ]);
    expect(agentOf(turns)).toMatchObject({ text: 'Done.', tools: [{ status: 'done' }] });
  });

  it('stops when the backend repeats a cursor', async () => {
    const fetchMock = serve([{ items: [user0], hasMore: true, next: 'u' }]);
    await createHttpRuntime().loadThread('c1');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
