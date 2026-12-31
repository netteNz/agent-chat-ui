import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AgentChat } from '../features/agent-chat/AgentChat.tsx';
import { mapItems } from '../features/agent-chat/runtime/mapItems.ts';
import type { Turn } from '../features/agent-chat/types.ts';
import { createFakeRuntime } from './fakeRuntime.ts';
import { triggerResizeObserverWidth } from './setup.ts';

type User = ReturnType<typeof userEvent.setup>;
type Fake = ReturnType<typeof createFakeRuntime>;

async function send(user: User, text: string) {
  await user.type(screen.getByPlaceholderText(/Message the agent/), `${text}{Enter}`);
}

/** Send a prompt and wait until the fake backend has the run and the UI subscribed to it. */
async function startRun(fake: Fake, user: User, text: string) {
  const before = fake.runs.length;
  await send(user, text);
  await waitFor(() => expect(fake.runs.length).toBe(before + 1));
  const run = fake.lastRun();
  await waitFor(() => expect(run.handlers).not.toBeNull());
  return run;
}

/** The thread pane only; the inspector's Artifact tab shows the same answer. */
const pane = () => within(screen.getByRole('main'));

const ready = () => screen.findByRole('heading', { name: 'Test Agent' });

describe('AgentChat shell (layout)', () => {
  it('uses backend agent info instead of seeded copy, and switches layouts with URL sync', async () => {
    const user = userEvent.setup();
    const { runtime } = createFakeRuntime();
    const { container } = render(<AgentChat runtime={runtime} />);

    expect(await ready()).toBeInTheDocument();
    expect(screen.getByText('Answers test questions.')).toBeInTheDocument();
    expect(screen.queryByText(/Northwind|Maya Reyes|analytics_prod/)).not.toBeInTheDocument();

    const root = container.firstElementChild as HTMLElement;
    expect(root).toHaveAttribute('data-layout', 'split');
    expect(screen.getByLabelText('Conversations')).toBeInTheDocument();
    expect(screen.getByLabelText('Inspector')).toBeInTheDocument();

    const layoutTabs = screen.getByRole('radiogroup', { name: 'Workspace layout' });
    await user.click(within(layoutTabs).getByRole('radio', { name: 'Artifact' }));
    expect(root).toHaveAttribute('data-layout', 'artifact');
    expect(window.location.search).toContain('layout=artifact');
    expect(screen.queryByLabelText('Conversations')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Inspector')).toBeInTheDocument();

    await user.click(within(layoutTabs).getByRole('radio', { name: 'Chat' }));
    expect(root).toHaveAttribute('data-layout', 'chat');
    expect(window.location.search).toContain('layout=chat');
    expect(screen.getByLabelText('Conversations')).toBeInTheDocument();
    expect(screen.queryByLabelText('Inspector')).not.toBeInTheDocument();
  });

  it.each([
    ['chat', 'chat'],
    ['split', 'split'],
    ['artifact', 'artifact'],
    // Legacy names from old bookmarks.
    ['focus', 'chat'],
    ['chat-first', 'split'],
    ['artifact-first', 'artifact'],
  ])('reads initial layout ?layout=%s as %s', async (param, mode) => {
    window.history.replaceState(null, '', `/?layout=${param}`);
    const { runtime } = createFakeRuntime();
    const { container } = render(<AgentChat runtime={runtime} />);
    expect(container.firstElementChild).toHaveAttribute('data-layout', mode);
    expect(screen.queryByLabelText('Inspector') === null).toBe(mode === 'chat');
    await ready();
  });

  it('accepts legacy values on the layout prop', async () => {
    const { runtime } = createFakeRuntime();
    const { container } = render(<AgentChat runtime={runtime} layout="artifact-first" />);
    expect(container.firstElementChild).toHaveAttribute('data-layout', 'artifact');
    await ready();
  });

  it('derives the selection from the panel state instead of drifting', async () => {
    window.history.replaceState(null, '', '/?layout=chat');
    const user = userEvent.setup();
    const { runtime } = createFakeRuntime();
    const { container } = render(<AgentChat runtime={runtime} />);
    await ready();
    const root = container.firstElementChild as HTMLElement;
    expect(screen.getByRole('radio', { name: 'Chat' })).toBeChecked();

    // Opening the panel from the nav rail while in Chat selects Split.
    await user.click(within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('button', { name: 'Trace' }));
    expect(root).toHaveAttribute('data-layout', 'split');
    expect(screen.getByRole('radio', { name: 'Split' })).toBeChecked();
    // The URL follows the panel too, not only switcher clicks.
    expect(window.location.search).toContain('layout=split');

    // Closing it with the inspector's X goes back to Chat.
    await user.click(screen.getByRole('button', { name: 'Close panel' }));
    expect(root).toHaveAttribute('data-layout', 'chat');
    expect(screen.getByRole('radio', { name: 'Chat' })).toBeChecked();
    expect(window.location.search).toContain('layout=chat');
  });

  it('leaves ?layout= alone on load, including legacy values', async () => {
    window.history.replaceState(null, '', '/?layout=focus');
    const { runtime } = createFakeRuntime();
    render(<AgentChat runtime={runtime} />);
    await ready();
    expect(window.location.search).toBe('?layout=focus');
  });

  it('marks the selected layout neutrally (no accent fill) and gives each option a tooltip', async () => {
    const { runtime } = createFakeRuntime();
    render(<AgentChat runtime={runtime} />);
    await ready();
    const selected = screen.getByRole('radio', { name: 'Split' });
    expect(selected.className).not.toMatch(/bg-accent/);
    expect(selected).toHaveAttribute('title', 'Conversation with the side panel');
    expect(screen.getByRole('radio', { name: 'Chat' })).toHaveAttribute('title', 'Conversation only');
    // The separate panel toggle only exists at compact widths.
    expect(screen.queryByRole('button', { name: /^(Show|Hide) panel$/ })).not.toBeInTheDocument();
  });

  it('auto-collapses history (<1200px) and inspector (<1000px) via ResizeObserver unless user overrides', async () => {
    const user = userEvent.setup();
    const { runtime } = createFakeRuntime();
    render(<AgentChat runtime={runtime} />);
    await ready();

    expect(screen.getByLabelText('Conversations')).toBeInTheDocument();
    expect(screen.getByLabelText('Inspector')).toBeInTheDocument();

    act(() => triggerResizeObserverWidth(1100));
    expect(screen.queryByLabelText('Conversations')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Inspector')).toBeInTheDocument();

    act(() => triggerResizeObserverWidth(900));
    expect(screen.queryByLabelText('Conversations')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Inspector')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show chats' }));
    expect(screen.getByLabelText('Conversations')).toBeInTheDocument();
  });

  it('shows an alert when the backend is unreachable', async () => {
    const { runtime } = createFakeRuntime({ agent: new Error('connect ECONNREFUSED') });
    render(<AgentChat runtime={runtime} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Can’t reach the agent backend.*ECONNREFUSED/,
    );
  });
});

describe('AgentChat history', () => {
  const thread: Turn[] = [
    { id: 'u1', role: 'user', time: '', text: 'What is 2+2?', files: [], context: [] },
    {
      id: 'a1',
      role: 'agent',
      time: '',
      status: 'completed',
      blocks: [{ type: 'tool', id: 'call_1' }, { type: 'text', text: 'The answer is **4**.' }],
      reasoning: { text: '', live: false },
      tools: [
        { id: 'call_1', kind: 'mcp', name: 'calculator', server: 'math', status: 'done', output: '4' },
      ],
      approvals: [],
      consents: [],
      text: 'The answer is **4**.',
      citations: [],
      rounds: [],
    },
  ];

  it('lists conversations from the backend and loads a thread when selected', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({
      conversations: [{ id: 'conv_1', title: 'Arithmetic help', createdAt: Date.now() / 1000 }],
      threads: { conv_1: thread },
    });
    render(<AgentChat runtime={fake.runtime} />);

    await user.click(await screen.findByRole('button', { name: /Arithmetic help/ }));
    expect(await screen.findByText('What is 2+2?')).toBeInTheDocument();
    expect(pane().getByText('4').tagName).toBe('STRONG');
    expect(screen.getByRole('button', { name: /calculator/ })).toBeInTheDocument();
    expect(fake.runtime.loadThread).toHaveBeenCalledWith('conv_1');
    // No seeded fallback conversation anywhere.
    expect(screen.queryByText(/EMEA/)).not.toBeInTheDocument();
  });

  it('shows honest states for a reloaded turn: no invented timing in the thread or the trace', async () => {
    const user = userEvent.setup();
    const reloaded = mapItems([
      { id: 'm1', type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Hi' }] },
      { id: 'r1', type: 'reasoning', summary: [{ text: 'thinking it over' }] },
      { id: 'f1', type: 'function_call', call_id: 'call_1', name: 'lookup', arguments: '{}' },
      { id: 'fo1', type: 'function_call_output', call_id: 'call_1', output: '42' },
      { id: 'm2', type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Done.' }] },
    ]);
    const fake = createFakeRuntime({
      conversations: [{ id: 'conv_1', title: 'Old chat', createdAt: Date.now() / 1000 }],
      threads: { conv_1: reloaded },
    });
    render(<AgentChat runtime={fake.runtime} />);
    await user.click(await screen.findByRole('button', { name: /Old chat/ }));

    expect(await pane().findByRole('button', { name: 'Thought' })).toBeInTheDocument();
    expect(pane().queryByText(/Thought for/)).not.toBeInTheDocument();

    await user.click(within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('button', { name: 'Trace' }));
    const inspector = screen.getByLabelText('Inspector');
    expect(within(inspector).getByRole('tab', { name: /^Trace$/ })).toBeInTheDocument(); // no count tag
    expect(within(inspector).getByText("Timing and usage aren't kept for reloaded turns.")).toBeInTheDocument();
    expect(within(inspector).queryByText('pending')).not.toBeInTheDocument();
    expect(within(inspector).queryByText(/0\.0s/)).not.toBeInTheDocument();
    expect(within(inspector).getByText('lookup')).toBeInTheDocument();
  });

  it('reattaches to an in-flight run after reload and replays its log', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({
      conversations: [{ id: 'conv_1', title: 'Long job', createdAt: Date.now() / 1000 }],
      threads: { conv_1: thread.slice(0, 1) },
      activeRuns: {
        conv_1: { id: 'run_live', log: [{ type: 'text_delta', itemId: 'm', delta: 'Partial so far' }] },
      },
    });
    render(<AgentChat runtime={fake.runtime} />);
    await user.click(await screen.findByRole('button', { name: /Long job/ }));
    expect(await pane().findByText('Partial so far')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
    expect(fake.runtime.events).toHaveBeenCalledWith('run_live', 0, expect.anything());
  });
});

describe('AgentChat streaming turns', () => {
  it('creates a conversation, streams text deltas as markdown, then shows actions and usage', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();

    const run = await startRun(fake, user, 'Hello agent');
    expect(fake.runtime.createConversation).toHaveBeenCalledWith('Hello agent');
    expect(screen.getByText('Working')).toBeInTheDocument();

    act(() => run.emit({ type: 'run_started', responseId: 'resp_1', conversationId: run.convId }));
    act(() =>
      run.emit(
        { type: 'text_delta', itemId: 'm', delta: 'Hi **there' },
        { type: 'text_delta', itemId: 'm', delta: '**, friend.' },
      ),
    );
    expect(await pane().findByText(/, friend\./)).toBeInTheDocument();
    expect(pane().getByText('there').tagName).toBe('STRONG');
    expect(pane().queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument();

    act(() => {
      run.emit({ type: 'usage', input: 10, output: 5 });
      run.finish();
    });
    expect(await pane().findByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(screen.getByText(/15 tokens/)).toBeInTheDocument();
    expect(screen.queryByText('Working')).not.toBeInTheDocument();
    // The new conversation appears in history under its prompt-derived title.
    expect(screen.getAllByText('Hello agent').length).toBeGreaterThanOrEqual(2);
  });

  it('renders tool done and failed states, and links Open in trace to the span', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} layout="chat" />);
    await ready();
    const run = await startRun(fake, user, 'Use tools');

    act(() => {
      run.emit(
        {
          type: 'tool_started',
          id: 'call_1',
          kind: 'mcp',
          name: 'search_docs',
          server: 'docs',
          args: { q: 'x' },
        },
        { type: 'tool_started', id: 'call_2', kind: 'openapi', name: 'getThing' },
      );
    });
    expect(await screen.findAllByText('Running…')).toHaveLength(2);
    act(() => {
      run.emit(
        { type: 'tool_completed', id: 'call_1', status: 'done', output: 'found it' },
        { type: 'tool_completed', id: 'call_2', status: 'failed', error: 'HTTP 500' },
        { type: 'text_delta', itemId: 'm', delta: 'Partial answer.' },
      );
      run.finish();
    });
    expect(await screen.findByText('Failed')).toBeInTheDocument();
    expect(screen.queryByText('Running…')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /search_docs/ }));
    expect(screen.getByText('found it')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Open in trace/ }));

    const inspector = screen.getByLabelText('Inspector');
    expect(within(inspector).getByRole('tab', { name: /Trace/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(within(inspector).getAllByText('search_docs').length).toBeGreaterThan(0);
    expect(within(inspector).getByText('Tool calls')).toBeInTheDocument();
  });

  it('round-trips an MCP approval: pending -> Approve -> backend call -> approved', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Delete the thing');

    act(() =>
      run.emit({
        type: 'approval_required',
        id: 'mcpr_1',
        name: 'delete_item',
        server: 'docs',
        args: { id: 7 },
      }),
    );
    const group = await screen.findByRole('group', { name: 'Approval for delete_item' });
    expect(within(group).getByText(/Approval needed/)).toBeInTheDocument();

    await user.click(within(group).getByRole('button', { name: 'Approve' }));
    expect(fake.runtime.approve).toHaveBeenCalledWith(run.runId, 'mcpr_1', true);
    await waitFor(() => expect(within(group).getByText('Approved')).toBeInTheDocument());
    expect(within(group).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('restores Approve/Deny when the approval request fails, so the user can retry', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Delete the thing');
    act(() => run.emit({ type: 'approval_required', id: 'mcpr_1', name: 'delete_item', server: 'docs' }));
    const group = await screen.findByRole('group', { name: 'Approval for delete_item' });

    vi.mocked(fake.runtime.approve).mockRejectedValueOnce(new Error('network down'));
    await user.click(within(group).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(within(group).getByRole('button', { name: 'Approve' })).toBeInTheDocument());
    expect(within(group).getByText(/Approval needed/)).toBeInTheDocument();
  });

  it('Stop before the run exists cancels it and leaves the conversation free for new messages', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();

    // Hold startTurn open so Stop lands before the run id comes back.
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const real = vi.mocked(fake.runtime.startTurn).getMockImplementation()!;
    vi.mocked(fake.runtime.startTurn).mockImplementationOnce(async (...args) => {
      await gate;
      return real(...args);
    });

    await send(user, 'First');
    await user.click(await screen.findByRole('button', { name: 'Stop' }));
    await act(async () => release());
    await waitFor(() => expect(fake.runtime.cancel).toHaveBeenCalled());

    // Not stuck "running": the next message starts a run instead of being queued.
    await startRun(fake, user, 'Second');
    expect(fake.runtime.startTurn).toHaveBeenCalledTimes(2);
  });

  it('shows an OAuth consent link that opens safely in a new tab', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Connect');
    act(() =>
      run.emit({
        type: 'consent_required',
        url: 'https://login.example.invalid/consent',
        server: 'crm',
      }),
    );
    const link = await screen.findByRole('link', { name: /Authorize/ });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('ends an errored run as failed with Retry (no stuck caret), and Retry resubmits', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    const { container } = render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Flaky question');

    act(() => {
      run.emit(
        { type: 'text_delta', itemId: 'm', delta: 'Starting' },
        { type: 'error', message: 'Upstream exploded', retryable: true },
      );
      run.finish('failed');
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Upstream exploded');
    expect(container.querySelector('[data-ledger-cursor]')).toBeNull();
    expect(screen.queryByText('Working')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(fake.runs).toHaveLength(2));
    expect(fake.lastRun().text).toBe('Flaky question');
    expect(fake.lastRun().convId).toBe(run.convId); // same conversation, not a new one
  });

  it('surfaces a failed turn start (e.g. 409 or network) as a failed turn with Retry', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    vi.mocked(fake.runtime.startTurn).mockRejectedValueOnce(
      new Error('A run is already active for this conversation'),
    );
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    await send(user, 'Hi');
    expect(await screen.findByRole('alert')).toHaveTextContent('already active');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('Stop calls the cancel endpoint and ends the turn as cancelled without draining the queue', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Long task');
    act(() => run.emit({ type: 'tool_started', id: 't1', kind: 'function', name: 'slow_tool' }));

    await user.type(await screen.findByPlaceholderText(/Add a follow-up/), 'Queued second{Enter}');
    expect(screen.getByText('1 queued')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect(fake.runtime.cancel).toHaveBeenCalledWith(run.runId);
    expect(await screen.findByText('Stopped by you')).toBeInTheDocument();
    expect(screen.getByText('Cancelled')).toBeInTheDocument(); // the in-flight tool row
    await new Promise((r) => setTimeout(r, 400));
    expect(fake.runs).toHaveLength(1); // queue must not auto-drain after Stop
  });

  it('sends a queued message to the conversation it was queued in, even after switching chats', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const first = await startRun(fake, user, 'First question');
    const convA = first.convId;

    await user.type(await screen.findByPlaceholderText(/Add a follow-up/), 'Queued for A{Enter}');
    expect(screen.getByText('1 queued')).toBeInTheDocument();

    // Switch to a fresh chat; the queue is per-conversation and is hidden here.
    await user.click(screen.getByRole('button', { name: /New chat/ }));
    expect(screen.queryByText('1 queued')).not.toBeInTheDocument();

    act(() => first.finish());
    await waitFor(() => expect(fake.runs).toHaveLength(2), { timeout: 2000 });
    expect(fake.lastRun().text).toBe('Queued for A');
    expect(fake.lastRun().convId).toBe(convA);
    expect(fake.runtime.createConversation).toHaveBeenCalledTimes(1);
  });
});

describe('AgentChat markdown safety', () => {
  it('never renders raw HTML from model output, and hardens links', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    const { container } = render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'xss?');

    act(() => {
      run.emit({
        type: 'text_delta',
        itemId: 'm',
        delta:
          'Before <script>window.__pwned = 1</script> <img src="x" onerror="window.__pwned=2"> after\n\n[docs](https://example.invalid/a) and [bad](javascript:alert(1))\n\n| Name | Qty |\n|---|--:|\n| Apples | 3 |\n',
      });
      run.finish();
    });
    await pane().findByRole('button', { name: 'Copy' });

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();

    const good = pane().getAllByRole('link', { name: /^docs/ })[0]!;
    expect(good).toHaveAttribute('target', '_blank');
    expect(good).toHaveAttribute('rel', 'noopener noreferrer');
    // react-markdown's default URL transform strips javascript: hrefs.
    for (const a of container.querySelectorAll('a')) {
      expect(a.getAttribute('href') ?? '').not.toMatch(/^javascript:/i);
    }

    // GFM tables render through the DataTable component.
    const table = pane().getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Name' })).toBeInTheDocument();
    expect(within(table).getByRole('cell', { name: 'Apples' })).toBeInTheDocument();
  });
});

describe('AgentChat inspector and files', () => {
  it('opens an answer in the Artifact tab and lists citations', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} layout="chat" />);
    await ready();
    const run = await startRun(fake, user, 'Summarize');
    act(() => {
      run.emit(
        { type: 'text_delta', itemId: 'm', delta: '# Findings\n\nAll good.' },
        { type: 'citation', title: 'Source doc', url: 'https://example.invalid/doc' },
      );
      run.finish();
    });
    await user.click(await screen.findByRole('button', { name: 'Open in inspector' }));
    const inspector = screen.getByLabelText('Inspector');
    expect(within(inspector).getAllByRole('heading', { name: 'Findings' }).length).toBeGreaterThan(0);
    expect(within(inspector).getByRole('link', { name: /^Source doc/ })).toHaveAttribute(
      'rel',
      'noopener noreferrer',
    );
    expect(within(inspector).getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(within(inspector).getByRole('button', { name: 'Download .md' })).toBeInTheDocument();
  });

  it('renders vault citations as Open in Obsidian pills and external ones with their host', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} layout="chat" />);
    await ready();
    const run = await startRun(fake, user, 'Notes?');
    act(() => {
      run.emit(
        { type: 'text_delta', itemId: 'm', delta: 'See notes.' },
        { type: 'citation', title: 'Arduino Basics', url: 'obsidian://open?vault=V&file=Wiki%2FArduino%20Basics' },
        { type: 'citation', title: 'Ext', url: 'https://example.invalid/doc' },
        { type: 'citation', title: 'Bad', url: 'obsidian://new?vault=V&name=x' },
      );
      run.finish();
    });
    const pill = await screen.findByRole('link', { name: /Arduino Basics/ });
    expect(pill).toHaveAttribute('href', 'obsidian://open?vault=V&file=Wiki%2FArduino%20Basics');
    expect(pill).not.toHaveAttribute('target');
    expect(pill).toHaveTextContent('Open in Obsidian');
    expect(screen.getByRole('link', { name: /Ext/ })).toHaveTextContent('example.invalid');
    expect(screen.queryByRole('link', { name: /Bad/ })).toBeNull();
  });

  it('uploads a file, shows it as a composer chip and sends it as an attachment', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();

    const file = new File(['a,b\n1,2'], 'data.csv', { type: 'text/csv' });
    await user.upload(screen.getByLabelText('Upload files'), file);
    expect(await screen.findByRole('button', { name: 'Remove data.csv' })).toBeInTheDocument();

    const inspector = screen.getByLabelText('Inspector');
    await user.click(within(inspector).getByRole('tab', { name: /Files/ }));
    expect(within(inspector).getByText('data.csv')).toBeInTheDocument();

    await send(user, 'Analyze this');
    await waitFor(() => expect(fake.runtime.startTurn).toHaveBeenCalled());
    expect(fake.runtime.startTurn).toHaveBeenCalledWith(expect.any(String), 'Analyze this', [
      { id: 'file-data.csv', filename: 'data.csv' },
    ]);
  });

  it('shows upload failures without breaking the composer', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    vi.mocked(fake.runtime.uploadFile).mockRejectedValueOnce(new Error('File exceeds 50 MB limit'));
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    await user.upload(screen.getByLabelText('Upload files'), new File(['x'], 'big.bin'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/big\.bin.*50 MB/);
  });

  it('@ mentions only files from this conversation and has no slash menu', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    await user.upload(screen.getByLabelText('Upload files'), new File(['x'], 'notes.txt'));
    await user.click(await screen.findByRole('button', { name: 'Remove notes.txt' }));

    const textarea = screen.getByPlaceholderText(/Message the agent/);
    await user.type(textarea, '/');
    expect(screen.queryByText('Commands')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Commands' })).not.toBeInTheDocument();

    await user.clear(textarea);
    await user.type(textarea, '@note');
    expect(screen.getByText('Add context')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Remove notes.txt' })).toBeInTheDocument();
  });

  it('supports Copy, feedback toggles, and the ⌘ N shortcut', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Hi');
    act(() => {
      run.emit({ type: 'text_delta', itemId: 'm', delta: 'Hello' });
      run.finish();
    });

    const copyBtn = await pane().findByRole('button', { name: 'Copy' });
    await user.click(copyBtn);
    expect(copyBtn.querySelector('.lucide-check')).toBeInTheDocument();

    const upBtn = screen.getByRole('button', { name: 'Good response' });
    await user.click(upBtn);
    expect(upBtn).toHaveClass('text-accent-text');
    await user.click(upBtn);
    expect(upBtn).not.toHaveClass('text-accent-text');

    await user.keyboard('{Meta>}n{/Meta}');
    expect(screen.getByRole('heading', { name: 'Test Agent' })).toBeInTheDocument();
  });
});

describe('AgentChat UX correctness', () => {
  it('only auto-scrolls while pinned to the bottom, and offers Jump to latest when it is not', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Stream a lot');

    // jsdom has no layout: fake a 400px viewport over 1000px of content.
    const scroller = screen.getByTestId('thread-scroll');
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 400 });

    act(() => run.emit({ type: 'text_delta', itemId: 'm', delta: 'first ' }));
    expect(scroller.scrollTop).toBe(1000); // pinned: followed the stream

    // Reader scrolls up past the 48px threshold.
    scroller.scrollTop = 100;
    fireEvent.scroll(scroller);
    act(() => run.emit({ type: 'text_delta', itemId: 'm', delta: 'more ' }));
    expect(scroller.scrollTop).toBe(100); // not dragged back down
    const jump = screen.getByRole('button', { name: /Jump to latest/ });

    await user.click(jump);
    expect(scroller.scrollTop).toBe(1000);
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).not.toBeInTheDocument();

    // Scrolled up again when the run finishes: the way back must not disappear with the run.
    scroller.scrollTop = 100;
    fireEvent.scroll(scroller);
    act(() => run.finish());
    await pane().findByRole('button', { name: 'Copy' });
    expect(screen.getByRole('button', { name: /Jump to latest/ })).toBeInTheDocument();
  });

  it('restores scroll when the thread remounts after a fullscreen inspector', async () => {
    // The remounted scroller is a new element whose mount effect restores scroll immediately,
    // so its fake layout has to exist before it mounts: stub on the prototype, keyed by test id.
    const isThread = (el: HTMLElement) => el.dataset.testid === 'thread-scroll';
    const h = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return isThread(this) ? 1000 : 0;
    });
    const c = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return isThread(this) ? 400 : 0;
    });
    try {
      const user = userEvent.setup();
      const fake = createFakeRuntime();
      render(<AgentChat runtime={fake.runtime} />);
      await ready();
      const run = await startRun(fake, user, 'Stream a lot');
      act(() => run.emit({ type: 'text_delta', itemId: 'm', delta: 'first ' }));
      if (screen.queryByRole('button', { name: 'Show panel' })) {
        await user.click(screen.getByRole('button', { name: 'Show panel' }));
      }

      const roundTrip = async () => {
        await user.click(await screen.findByRole('button', { name: 'Open full screen' }));
        expect(screen.queryByTestId('thread-scroll')).not.toBeInTheDocument();
        act(() => run.emit({ type: 'text_delta', itemId: 'm', delta: 'more ' }));
        await user.click(screen.getByRole('button', { name: 'Exit full screen' }));
        return screen.getByTestId('thread-scroll');
      };

      // Following reader: back at the bottom after remount, no Jump button.
      const following = await roundTrip();
      expect(following.scrollTop).toBe(1000);
      expect(screen.queryByRole('button', { name: /Jump to latest/ })).not.toBeInTheDocument();

      // Parked reader: stays put (fresh scroller starts at 0) and keeps the way back.
      following.scrollTop = 100;
      fireEvent.scroll(following);
      const parked = await roundTrip();
      expect(parked.scrollTop).not.toBe(1000);
      expect(screen.getByRole('button', { name: /Jump to latest/ })).toBeInTheDocument();
    } finally {
      h.mockRestore();
      c.mockRestore();
    }
  });

  it('opens the narrow-screen inspector as a modal dialog and returns focus on Esc', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    act(() => triggerResizeObserverWidth(800));

    const opener = await screen.findByRole('button', { name: 'Show panel' });
    await user.click(opener);
    const sheet = await screen.findByRole('dialog', { name: 'Inspector' });
    expect(sheet).toHaveAttribute('aria-modal', 'true');
    expect(sheet).toHaveFocus();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it('announces only real run transitions, not conversation switches', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({ conversations: [{ id: 'c_idle', title: 'Idle chat' }] });
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const status = () => screen.getAllByRole('status').find((el) => el.className.includes('sr-only'))!;

    const run = await startRun(fake, user, 'Go');
    await waitFor(() => expect(status()).toHaveTextContent('Response started'));

    // Switch to an idle conversation while the run continues: no "finished".
    await user.click(screen.getByRole('button', { name: /Idle chat/ }));
    expect(status()).toHaveTextContent('Response started');
    expect(run.cancelled).toBe(false);
  });

  it('does not send on Enter while an IME composition is active', async () => {
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const ta = screen.getByRole('combobox', { name: 'Message' });
    fireEvent.change(ta, { target: { value: 'こんにちは' } });

    fireEvent.keyDown(ta, { key: 'Enter', isComposing: true });
    expect(fake.runtime.startTurn).not.toHaveBeenCalled();

    fireEvent.keyDown(ta, { key: 'Enter' });
    await waitFor(() => expect(fake.runtime.startTurn).toHaveBeenCalled());
  });

  it('Ctrl+N starts a new chat like Cmd+N', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({ conversations: [{ id: 'c1', title: 'Old chat' }] });
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    await user.click(await screen.findByRole('button', { name: /Old chat/ }));
    await user.keyboard('{Control>}n{/Control}');
    expect(screen.getByRole('heading', { name: 'Test Agent' })).toBeInTheDocument();
  });

  it('layout switcher is a radiogroup that moves with the arrow keys', async () => {
    const user = userEvent.setup();
    const { runtime } = createFakeRuntime();
    render(<AgentChat runtime={runtime} />);
    await ready();
    const split = screen.getByRole('radio', { name: 'Split' });
    expect(split).toBeChecked();
    split.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Artifact' })).toBeChecked();
    await user.keyboard('{ArrowRight}'); // wraps around
    expect(screen.getByRole('radio', { name: 'Chat' })).toBeChecked();
  });
});

describe('AgentChat run ledger', () => {
  it('shows the live cursor only while streaming, then total and tokens in the gutter', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    const { container } = render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Ledger please');

    act(() => run.emit({ type: 'text_delta', itemId: 'm', delta: 'Working on it.' }));
    expect(container.querySelectorAll('[data-ledger-cursor]')).toHaveLength(1);

    act(() => {
      run.emit({ type: 'usage', input: 1000, output: 240 });
      run.finish();
    });
    expect(await screen.findByText('1,240 tokens')).toBeInTheDocument();
    expect(container.querySelector('[data-ledger-cursor]')).toBeNull();
  });

  it('collapses the gutter to one inline line when the thread is narrow', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Narrow please');
    act(() => {
      run.emit({ type: 'text_delta', itemId: 'm', delta: 'Done.' });
      run.emit({ type: 'usage', input: 100, output: 20 });
      run.finish();
    });
    await pane().findByRole('button', { name: 'Copy' });

    act(() => triggerResizeObserverWidth(500));
    // Exactly one place carries the figures: the inline line, not a gutter cell.
    expect(await screen.findAllByText('120 tokens')).toHaveLength(1);
  });
});

describe('AgentChat empty state', () => {
  it('offers starters built from the agent tools; picking one fills the composer without sending', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({
      agent: {
        name: 'Test Agent',
        description: 'Answers test questions.',
        model: 'gpt-test',
        tools: [
          { type: 'function', label: 'vault_search' },
          { type: 'function', label: 'vault_search' },
          { type: 'mcp', label: 'docs' },
        ],
      },
    });
    render(<AgentChat runtime={fake.runtime} />);
    await ready();

    // Duplicate tool labels collapse to one starter.
    const starter = screen.getByRole('button', { name: /vault search/ });
    expect(screen.getAllByRole('button', { name: /^Use .+ to…$/ })).toHaveLength(2);
    await user.click(starter);
    // Fills an open stem (with trailing space) for the user to finish.
    expect(screen.getByRole('combobox', { name: 'Message' })).toHaveValue('Use vault search to ');
    expect(fake.runtime.startTurn).not.toHaveBeenCalled();
  });
});

describe('AgentChat approvals decided elsewhere', () => {
  const ask = (run: { emit: (...e: never[]) => void }, id = 'mcpr_1', name = 'delete_item') =>
    act(() => (run.emit as (e: object) => void)({ type: 'approval_required', id, name, server: 'docs' }));
  const resolved = (id: string, approved: boolean, source: string) => ({
    type: 'approval_resolved' as const,
    id,
    approved,
    source,
  });

  it('clears the buttons when Discord decides, and says so', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Delete the thing');
    ask(run);
    const group = await screen.findByRole('group', { name: 'Approval for delete_item' });

    act(() => run.emit(resolved('mcpr_1', true, 'discord')));
    expect(within(group).getByText('Approved in Discord')).toBeInTheDocument();
    expect(within(group).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Approval needed/)).not.toBeInTheDocument();
    expect(pane().getByText('Working')).toBeInTheDocument(); // out of awaiting_approval
  });

  it('shows an automatic denial and tolerates a source it does not know', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Delete things');
    ask(run, 'a1', 'first');
    ask(run, 'a2', 'second');
    const first = await screen.findByRole('group', { name: 'Approval for first' });
    const second = screen.getByRole('group', { name: 'Approval for second' });
    act(() => run.emit(resolved('a1', false, 'timeout')));
    expect(within(first).getByText('Denied automatically, no answer in time')).toBeInTheDocument();
    // The other approval is still pending, so the turn keeps waiting and its buttons stay.
    expect(within(second).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    act(() => run.emit(resolved('a2', true, 'carrier-pigeon')));
    expect(within(second).getByText('Approved elsewhere')).toBeInTheDocument();
  });

  it('is idempotent when the event follows the click (web source adds no note)', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Delete the thing');
    ask(run);
    const group = await screen.findByRole('group', { name: 'Approval for delete_item' });
    await user.click(within(group).getByRole('button', { name: 'Approve' }));
    act(() => run.emit(resolved('mcpr_1', true, 'web')));
    act(() => run.emit(resolved('mcpr_1', true, 'web'))); // replay
    expect(within(group).getByText('Approved')).toBeInTheDocument();
    expect(within(group).queryByText(/Approved in/)).not.toBeInTheDocument();
    expect(fake.runtime.approve).toHaveBeenCalledTimes(1);
  });

  it('keeps the event decision when it arrives while our request is in flight and then fails (404)', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Delete the thing');
    ask(run);
    const group = await screen.findByRole('group', { name: 'Approval for delete_item' });

    let fail!: (e: Error) => void;
    vi.mocked(fake.runtime.approve).mockReturnValueOnce(new Promise((_, rej) => (fail = rej)));
    await user.click(within(group).getByRole('button', { name: 'Deny' }));
    act(() => run.emit(resolved('mcpr_1', true, 'discord'))); // Discord won the race
    await act(async () => fail(new Error('HTTP 404')));
    expect(within(group).getByText('Approved in Discord')).toBeInTheDocument();
    expect(within(group).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByText(/didn’t go through/)).not.toBeInTheDocument();
  });

  it('adopts a 409 "already decided" as the resolved state, with no error', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Delete the thing');
    ask(run);
    const group = await screen.findByRole('group', { name: 'Approval for delete_item' });
    vi.mocked(fake.runtime.approve).mockResolvedValueOnce({ alreadyResolved: true, approved: false });
    await user.click(within(group).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(within(group).getByText('Denied elsewhere')).toBeInTheDocument());
    expect(within(group).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText(/didn’t go through/)).not.toBeInTheDocument();
  });

  it('still rolls back on a plain failure when nothing settled the approval', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Delete the thing');
    ask(run);
    const group = await screen.findByRole('group', { name: 'Approval for delete_item' });
    vi.mocked(fake.runtime.approve).mockRejectedValueOnce(new Error('HTTP 404'));
    await user.click(within(group).getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText(/Approval didn’t go through/)).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  });

  it('rebuilds the decision when re-attaching and replaying from seq 0', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({
      conversations: [{ id: 'conv_1', title: 'Gated job', createdAt: Date.now() / 1000 }],
      activeRuns: {
        conv_1: {
          id: 'run_live',
          log: [
            { type: 'approval_required', id: 'mcpr_1', name: 'delete_item', server: 'docs' },
            { type: 'approval_resolved', id: 'mcpr_1', approved: false, source: 'discord' },
            { type: 'text_delta', itemId: 'm', delta: 'Skipped it.' },
          ],
        },
      },
    });
    render(<AgentChat runtime={fake.runtime} />);
    await user.click(await screen.findByRole('button', { name: /Gated job/ }));
    expect(await pane().findByText('Denied in Discord')).toBeInTheDocument();
    expect(pane().queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('never leaves buttons active once the turn is over', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Delete the thing');
    ask(run);
    await screen.findByRole('group', { name: 'Approval for delete_item' });
    act(() => run.finish('failed'));
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deny' })).not.toBeInTheDocument();
  });
});

describe('AgentChat lost run recovery', () => {
  const gone = () => Object.assign(new Error('Run not found'), { status: 404 });
  const history = (text: string): Turn[] => [
    { id: 'h1', role: 'user', time: '', text, files: [], context: [] },
  ];

  it('reloads the conversation, re-attaches to the active run and keeps queued messages', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Tell me a story');
    await user.type(await screen.findByPlaceholderText(/Add a follow-up/), 'Queued second{Enter}');
    expect(screen.getByText('1 queued')).toBeInTheDocument();

    const next = fake.newRun(run.convId, 'run_after_restart');
    vi.mocked(fake.runtime.loadThread).mockResolvedValueOnce(history('Tell me a story'));
    vi.mocked(fake.runtime.activeRun).mockResolvedValueOnce({ id: next.runId });
    act(() => run.handlers!.onError(gone()));

    await waitFor(() =>
      expect(fake.runtime.events).toHaveBeenCalledWith('run_after_restart', 0, expect.anything()),
    );
    await waitFor(() => expect(next.handlers).not.toBeNull());
    act(() => next.emit({ type: 'text_delta', itemId: 'm', delta: 'Once upon a time' }));
    expect(await pane().findByText('Once upon a time')).toBeInTheDocument();
    expect(pane().getAllByText('Tell me a story')).toHaveLength(2); // title + one user turn, not duplicated
    expect(screen.getByText('1 queued')).toBeInTheDocument();
    expect(fake.runtime.startTurn).toHaveBeenCalledTimes(1);

    // The queue then drains normally when the recovered run completes.
    act(() => next.finish());
    await waitFor(() => expect(fake.runtime.startTurn).toHaveBeenCalledTimes(2));
  });

  it('does not loop when the re-attached run 404s again', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Tell me a story');
    const next = fake.newRun(run.convId, 'run_again');
    vi.mocked(fake.runtime.loadThread).mockResolvedValue(history('Tell me a story'));
    vi.mocked(fake.runtime.activeRun).mockResolvedValue({ id: next.runId });
    act(() => run.handlers!.onError(gone()));
    await waitFor(() => expect(next.handlers).not.toBeNull());
    act(() => next.handlers!.onError(gone()));

    expect(await screen.findByText(/Lost the run stream/)).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(fake.runtime.activeRun).toHaveBeenCalledTimes(1);
    expect(fake.runtime.loadThread).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
  });

  it('keeps the failed turn and frees the composer when no run is active', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Tell me a story');
    vi.mocked(fake.runtime.loadThread).mockResolvedValueOnce(history('Tell me a story'));
    act(() => run.handlers!.onError(gone()));
    expect(await screen.findByText(/Lost the run stream/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument());
    expect(pane().getAllByText('Tell me a story')).toHaveLength(2); // title + one user turn
    expect(fake.runtime.activeRun).toHaveBeenCalledTimes(1);
  });

  it('does not touch a conversation the user has left while reloading', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Tell me a story');
    const next = fake.newRun(run.convId, 'run_late');
    let release!: (t: Turn[]) => void;
    vi.mocked(fake.runtime.loadThread).mockReturnValueOnce(new Promise((r) => (release = r)));
    vi.mocked(fake.runtime.activeRun).mockResolvedValueOnce({ id: next.runId });
    act(() => run.handlers!.onError(gone()));
    await user.click(screen.getByRole('button', { name: /New chat/ }));
    await act(async () => release(history('Tell me a story')));

    expect(fake.runtime.events).toHaveBeenCalledTimes(1); // never attached to run_late
    expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
  });

  it.each([
    ['the recovery reload fails', gone(), 1],
    ['the backend stayed unreachable', new Error('HTTP 503'), 0],
  ])('re-selecting loads afresh, without duplicates, after %s', async (_name, loss, failedLoads) => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Tell me a story');
    if (failedLoads) vi.mocked(fake.runtime.loadThread).mockRejectedValueOnce(new Error('HTTP 502'));
    act(() => run.handlers!.onError(loss));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument());
    expect(pane().getByText(/Lost the run stream/)).toBeInTheDocument();

    const next = fake.newRun(run.convId, 'run_still_going');
    vi.mocked(fake.runtime.loadThread).mockResolvedValueOnce(history('Tell me a story'));
    vi.mocked(fake.runtime.activeRun).mockResolvedValueOnce({ id: next.runId });
    await user.click(await screen.findByRole('button', { name: /^Tell me a story/ }));

    await waitFor(() => expect(next.handlers).not.toBeNull());
    act(() => next.emit({ type: 'text_delta', itemId: 'm', delta: 'Once upon a time' }));
    expect(await pane().findByText('Once upon a time')).toBeInTheDocument();
    expect(pane().getAllByText('Tell me a story')).toHaveLength(2); // title + one user turn
    expect(pane().queryByText(/Lost the run stream/)).not.toBeInTheDocument();
  });

  it('fails the turn without reloading for a non-404 loss', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const run = await startRun(fake, user, 'Tell me a story');
    act(() => run.handlers!.onError(new Error('HTTP 503')));
    expect(await screen.findByText(/Lost the run stream: HTTP 503/)).toBeInTheDocument();
    expect(fake.runtime.activeRun).not.toHaveBeenCalled();
  });
});
