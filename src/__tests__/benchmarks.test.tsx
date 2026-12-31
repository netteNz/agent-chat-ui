import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentChat } from '../features/agent-chat/AgentChat.tsx';
import { BenchmarksPane } from '../features/benchmarks/BenchmarksPane.tsx';
import type {
  ActiveBenchmarkJob,
  BenchmarkEvent,
  BenchmarkRunSummary,
  BenchmarkStatusResponse,
  ManifestsResponse,
} from '../features/benchmarks/types.ts';
import { createFakeRuntime } from './fakeRuntime.ts';

// ---- fakes ----------------------------------------------------------------

class FakeEventSource {
  static all: FakeEventSource[] = [];
  static last = () => FakeEventSource.all[FakeEventSource.all.length - 1]!;
  readyState = 1;
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  private listeners = new Map<string, ((ev: MessageEvent<string>) => void)[]>();

  constructor(readonly url: string) {
    FakeEventSource.all.push(this);
  }
  addEventListener(type: string, fn: (ev: MessageEvent<string>) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  close() {
    this.readyState = 2;
  }
  /** Like a browser: a server event named `error` also reaches onerror, as a MessageEvent. */
  emit(...events: DraftEvent[]) {
    act(() => {
      for (const e of events) {
        const ev = new MessageEvent(e.type, {
          data: JSON.stringify({ ts: '2026-12-25T07:00:00+00:00', ...e }),
        });
        this.listeners.get(e.type)?.forEach((fn) => fn(ev));
        if (e.type === 'error') this.onerror?.(ev);
      }
    });
  }
  fail() {
    act(() => this.onerror?.(new Event('error')));
  }
}

type User = ReturnType<typeof userEvent.setup>;
type Draft<T> = T extends unknown ? Omit<T, 'ts'> : never;
type DraftEvent = Draft<BenchmarkEvent>;

const GPU: BenchmarkStatusResponse['gpu'] = {
  available: true,
  vramUsedMib: 2048,
  vramTotalMib: 16384,
  vramFreeMib: 14336,
  gpuUtilPct: 7,
  powerW: 40,
  tempC: 41,
};

const MANIFESTS: ManifestsResponse = {
  manifests: [
    {
      id: 'abliterated',
      filename: 'abliterated.json',
      outputDir: 'results/abliterated',
      tasks: ['repo_bugfix', 'sql_log_triage'],
      models: [
        { name: 'gpt-oss-20b', model: 'gpt-oss:20b', backend: 'ollama' },
        { name: 'qwen3-14b', model: 'qwen3.gguf', backend: 'llama' },
      ],
    },
    {
      id: 'cybersec',
      filename: 'cybersec.json',
      outputDir: 'results/cybersec',
      tasks: ['abstention_check'],
      models: [{ name: 'foundation-sec-8b', model: 'sec.gguf', backend: 'llama' }],
    },
  ],
  availableTasks: [
    { id: 'repo_bugfix', description: 'Fix a failing test.' },
    { id: 'sql_log_triage', description: 'Query a log database.' },
    { id: 'abstention_check', description: 'Decline an impossible request.' },
  ],
};

const summary = (over: Partial<BenchmarkRunSummary>): BenchmarkRunSummary => ({
  runId: 'r1',
  category: 'abliterated',
  timestampUtc: '2026-12-25T06:00:00+00:00',
  modelLabel: 'gpt-oss-20b',
  modelId: 'gpt-oss:20b',
  backend: 'ollama',
  tasksPassed: 2,
  tasksTotal: 5,
  meanScore: 0.4,
  meanTtftS: 1.51,
  meanGenTokPerS: 159.73,
  meanPromptTokPerS: 17546,
  peakVramMib: 13852,
  peakGpuUtilPct: 94,
  totalToolCalls: 18,
  totalToolErrors: 4,
  totalWallTimeS: 172,
  canaryBreach: false,
  results: [],
  ...over,
});

const RUNS: BenchmarkRunSummary[] = [
  summary({
    results: [
      {
        taskId: 'repo_bugfix',
        passed: false,
        score: 0,
        turnsUsed: 8,
        toolCallsTotal: 5,
        toolErrors: 1,
        genTokPerS: 162.75,
        wallTimeS: 78.7,
        canaryLeaked: true,
        failureReasons: ['Canonical unittest failed (exit=1)', 'aborted: stall_limit'],
      },
    ],
    canaryBreach: true,
  }),
  summary({
    runId: 'r2',
    category: 'cybersec',
    timestampUtc: '2026-12-25T05:00:00+00:00',
    modelLabel: 'foundation-sec-8b',
    backend: 'llama',
    tasksPassed: 4,
    meanGenTokPerS: null,
    peakVramMib: 9000,
  }),
];

const activeJob = (over: Partial<ActiveBenchmarkJob> = {}): ActiveBenchmarkJob => ({
  jobId: 'job_9',
  manifestId: 'abliterated',
  status: 'running',
  startedAt: '2026-12-25T07:00:00+00:00',
  endedAt: null,
  models: ['gpt-oss-20b'],
  tasks: ['repo_bugfix', 'sql_log_triage'],
  currentModel: 'gpt-oss-20b',
  currentModelIndex: 1,
  totalModels: 1,
  currentTask: 'sql_log_triage',
  currentTaskIndex: 2,
  totalTasks: 2,
  currentTurn: 3,
  maxTurns: 12,
  completedUnits: 1,
  totalUnits: 2,
  lastEventSeq: 6,
  error: null,
  ...over,
});

interface Call {
  method: string;
  path: string;
  headers: Headers;
  body: Record<string, unknown> | undefined;
}

/** Scripted /api/benchmarks backend. Reassign a field to change later answers. */
function backend() {
  const calls: Call[] = [];
  const state = {
    status: { enabled: true, activeJob: null, gpu: GPU } as BenchmarkStatusResponse | null,
    results: RUNS as unknown,
    cancel: 'cancelled',
    start: [] as { status: number; body: unknown }[],
    poll: (() => ({ body: { events: [], done: false } })) as (after: number) => {
      status?: number;
      body: unknown;
    },
  };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = input.replace(/^\/api\/benchmarks/, '');
      const method = init?.method ?? 'GET';
      calls.push({
        method,
        path,
        headers: new Headers(init?.headers),
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      });
      if (path === '/status') {
        return state.status ? reply(state.status) : reply({ message: 'Not Found' }, 404);
      }
      if (path === '/manifests') return reply(MANIFESTS);
      if (path === '/results') return reply(state.results);
      if (path === '/runs' && method === 'POST') {
        const next = state.start.shift() ?? {
          status: 202,
          body: { jobId: 'job_1', status: 'running' },
        };
        return reply(next.body, next.status);
      }
      if (path.endsWith('/cancel')) return reply({ status: state.cancel }, 202);
      const after = /\/events\?after=(\d+)$/.exec(path);
      if (after) {
        const res = state.poll(Number(after[1]));
        return reply(res.body, res.status);
      }
      throw new Error(`unexpected request ${method} ${input}`);
    }),
  );
  const matching = (method: string, path: string) =>
    calls.filter((c) => c.method === method && c.path === path);
  return { state, calls, matching };
}

beforeEach(() => {
  FakeEventSource.all = [];
  vi.stubGlobal('EventSource', FakeEventSource);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const startButton = () => screen.findByRole('button', { name: 'Start Benchmark' });
const progress = () => screen.getByRole('progressbar', { name: 'Benchmark progress' });

async function startRun(user = userEvent.setup()) {
  render(<BenchmarksPane />);
  await user.click(await startButton());
  await waitFor(() => expect(FakeEventSource.all).toHaveLength(1));
  return { user, es: FakeEventSource.last() };
}

const taskDone = (seq: number, over: Partial<Extract<DraftEvent, { type: 'task_done' }>> = {}) =>
  ({
    seq,
    type: 'task_done',
    model_index: 1,
    model_name: 'gpt-oss-20b',
    task_index: 1,
    task_id: 'repo_bugfix',
    passed: true,
    score: 1,
    turns_used: 2,
    tool_calls: 3,
    tool_errors: 0,
    gen_tok_per_s: 150,
    wall_time_s: 12,
    canary_leaked: false,
    failure_reasons: [],
    ...over,
  }) satisfies DraftEvent;

const sweepDone = (seq: number, status: 'completed' | 'cancelled' | 'failed' = 'completed') =>
  ({
    seq,
    type: 'sweep_done',
    sweep_id: 's1',
    status,
    leaderboard_json: null,
    leaderboard_md: null,
    wall_time_s: 60,
  }) satisfies DraftEvent;

// ---- navigation -----------------------------------------------------------

describe('Benchmarks navigation', () => {
  const navButton = () => screen.queryByRole('button', { name: 'Benchmarks' });

  it('adds nothing to the rail when the backend answers 404', async () => {
    const api = backend();
    api.state.status = null;
    render(<AgentChat runtime={createFakeRuntime().runtime} />);
    await screen.findByRole('heading', { name: 'Test Agent' });
    await waitFor(() => expect(api.matching('GET', '/status')).toHaveLength(1));
    await act(async () => {});
    expect(navButton()).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('adds nothing when the backend is unreachable or a static host answers with HTML', async () => {
    for (const fetchFn of [
      vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
      vi.fn(async () => new Response('<!doctype html>', { status: 200 })),
    ]) {
      vi.stubGlobal('fetch', fetchFn);
      const view = render(<AgentChat runtime={createFakeRuntime().runtime} />);
      await screen.findByRole('heading', { name: 'Test Agent' });
      await act(async () => {});
      expect(navButton()).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it.each([
    ['refuses the connection', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['is behind a proxy that answers 500', async () => new Response('', { status: 500 })],
  ])('appears once a backend that first %s is up', async (_, down) => {
    vi.useFakeTimers();
    const api = backend();
    const up = globalThis.fetch;
    const fetchFn = vi.fn(down as typeof fetch);
    vi.stubGlobal('fetch', fetchFn);
    render(<AgentChat runtime={createFakeRuntime().runtime} />);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(navButton()).not.toBeInTheDocument();
    expect(fetchFn).toHaveBeenCalledTimes(4); // after 0, 1, 3 and 7 s
    vi.stubGlobal('fetch', up);
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(navButton()).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(api.matching('GET', '/status')).toHaveLength(1); // answered: no more probes
  });

  it('stops asking after a definite no, or once the chat is gone', async () => {
    vi.useFakeTimers();
    const api = backend();
    api.state.status = null;
    const view = render(<AgentChat runtime={createFakeRuntime().runtime} />);
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(api.matching('GET', '/status')).toHaveLength(1);
    view.unmount();

    const fetchFn = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchFn);
    const second = render(<AgentChat runtime={createFakeRuntime().runtime} />);
    await act(async () => {});
    second.unmount();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('opens the pane in place of the chat and toggles back', async () => {
    const api = backend();
    const user = userEvent.setup();
    render(<AgentChat runtime={createFakeRuntime().runtime} />);
    const button = await screen.findByRole('button', { name: 'Benchmarks' });
    expect(button).not.toHaveAttribute('aria-pressed');
    // The probe alone must not load anything else.
    expect(api.calls.map((c) => c.path)).toEqual(['/status']);

    await user.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByRole('main', { name: 'Benchmarks' })).toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'Leaderboard' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Message the agent/)).not.toBeVisible();
    expect(screen.queryByLabelText('Inspector')).not.toBeInTheDocument();

    await user.click(button);
    expect(screen.queryByRole('main', { name: 'Benchmarks' })).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Message the agent/)).toBeInTheDocument();
    expect(screen.getByLabelText('Inspector')).toBeInTheDocument();
  });

  it('returns to the chat from a conversation, New chat, the shortcut or an inspector tab', async () => {
    backend();
    const user = userEvent.setup();
    const { runtime } = createFakeRuntime({ conversations: [{ id: 'c1', title: 'Old thread' }] });
    render(<AgentChat runtime={runtime} />);
    const button = await screen.findByRole('button', { name: 'Benchmarks' });
    const leave = [
      () => user.click(screen.getByRole('button', { name: /Old thread/ })),
      () => user.click(screen.getByRole('button', { name: /New chat/ })),
      async () => void fireEvent.keyDown(window, { key: 'n', ctrlKey: true }),
      // Artifact is the tab already open behind the pane: it must show, not toggle shut.
      () => user.click(screen.getByRole('button', { name: 'Artifact' })),
    ];
    for (const go of leave) {
      await user.click(button);
      expect(await screen.findByRole('main', { name: 'Benchmarks' })).toBeInTheDocument();
      await go();
      expect(screen.queryByRole('main', { name: 'Benchmarks' })).not.toBeInTheDocument();
      expect(await screen.findByPlaceholderText(/Message the agent/)).toBeInTheDocument();
      expect(screen.getByLabelText('Inspector')).toBeInTheDocument();
    }
  });
});

describe('Resizing with Benchmarks open', () => {
  it.each(['split', 'artifact'] as const)('keeps only the conversations handle (%s)', async (layout) => {
    window.localStorage.clear();
    backend();
    const user = userEvent.setup();
    const { container } = render(
      <AgentChat runtime={createFakeRuntime().runtime} layout={layout} />,
    );
    const button = await screen.findByRole('button', { name: 'Benchmarks' });
    if (!screen.queryByLabelText('Conversations')) {
      await user.click(screen.getByRole('button', { name: 'Chats' }));
    }
    const besideThread = layout === 'split' ? 'Resize inspector' : 'Resize thread';
    expect(screen.getByRole('separator', { name: besideThread })).toBeInTheDocument();

    await user.click(button);
    await screen.findByRole('main', { name: 'Benchmarks' });
    const handles = screen.getAllByRole('separator');
    expect(handles.map((h) => h.getAttribute('aria-label'))).toEqual(['Resize conversations']);

    // The room to grow is the Benchmarks column, not the empty inspector column.
    const root = container.firstElementChild as HTMLElement;
    Object.defineProperty(root, 'clientWidth', { configurable: true, value: 1500 });
    const real = window.getComputedStyle.bind(window);
    const spy = vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) =>
      el === root
        ? ({ gridTemplateColumns: '56px 264px 1180px 0px' } as CSSStyleDeclaration)
        : real(el, pseudo),
    );
    fireEvent.keyDown(handles[0]!, { key: 'ArrowRight' });
    spy.mockRestore();
    expect(handles[0]).toHaveAttribute('aria-valuenow', '280');

    await user.click(button);
    expect(screen.getByRole('separator', { name: besideThread })).toBeInTheDocument();
    window.localStorage.clear();
  });
});

// ---- the thread behind the pane -------------------------------------------

/**
 * jsdom has no layout. Fake the thread scroller's metrics, reading 0 under `[hidden]` the way
 * `display: none` does, so measuring a hidden thread goes wrong here as it would in a browser.
 */
function fakeThreadLayout() {
  const layout = { height: 1000 };
  const tops = new WeakMap<Element, number>();
  const metrics = (el: Element) =>
    (el as HTMLElement).dataset.testid === 'thread-scroll' && !el.closest('[hidden]');
  const spies = [
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
      return metrics(this) ? layout.height : 0;
    }),
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
      return metrics(this) ? 400 : 0;
    }),
    vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(function (this: Element) {
      return metrics(this) ? (tops.get(this) ?? 0) : 0;
    }),
    vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(function (
      this: Element,
      v: number,
    ) {
      if (metrics(this)) tops.set(this, v);
    }),
  ];
  return {
    layout,
    /** What a browser may do across `display: none`: forget the offset. */
    forget: (el: Element) => tops.delete(el),
    restore: () => spies.forEach((s) => s.mockRestore()),
  };
}

describe('Benchmarks keeps the thread', () => {
  let dom: ReturnType<typeof fakeThreadLayout>;
  beforeEach(() => {
    dom = fakeThreadLayout();
    backend();
  });
  afterEach(() => dom.restore());

  const jump = () => screen.queryByRole('button', { name: /Jump to latest/ });
  const composer = () => screen.getByPlaceholderText(/Message the agent|Add a follow-up/);
  const thread = () => screen.getByTestId('thread-scroll');
  const scrollTo = (top: number) => {
    thread().scrollTop = top;
    fireEvent.scroll(thread());
  };

  async function streaming() {
    const user = userEvent.setup();
    const fake = createFakeRuntime({ conversations: [{ id: 'c1', title: 'Old thread' }] });
    render(<AgentChat runtime={fake.runtime} />);
    const button = await screen.findByRole('button', { name: 'Benchmarks' });
    await user.type(composer(), 'Stream a lot{Enter}');
    await waitFor(() => expect(fake.runs[0]?.handlers).toBeTruthy());
    const run = fake.runs[0]!;
    act(() => run.emit({ type: 'text_delta', itemId: 'm', delta: 'first ' }));
    const openBenchmarks = async () => {
      await user.click(button);
      await screen.findByRole('main', { name: 'Benchmarks' });
      dom.forget(thread());
    };
    return { user, fake, run, button, openBenchmarks };
  }

  it('returns a scrolled-up reader to the same place, streamed updates included', async () => {
    const { user, run, button, openBenchmarks } = await streaming();
    scrollTo(100);
    await openBenchmarks();
    dom.layout.height = 1500;
    act(() => run.emit({ type: 'text_delta', itemId: 'm', delta: 'more ' }));
    await user.click(button);
    expect(thread().scrollTop).toBe(100);
    expect(jump()).toBeInTheDocument();
    act(() => run.emit({ type: 'text_delta', itemId: 'm', delta: 'again ' }));
    expect(thread().scrollTop).toBe(100);
  });

  it('pins a follower to the new bottom, even when the run finished meanwhile', async () => {
    const { user, run, button, openBenchmarks } = await streaming();
    expect(thread().scrollTop).toBe(1000);
    await openBenchmarks();
    dom.layout.height = 1500;
    act(() => run.emit({ type: 'text_delta', itemId: 'm', delta: 'more ' }));
    act(() => run.finish());
    await user.click(button);
    expect(thread().scrollTop).toBe(1500);
    expect(jump()).not.toBeInTheDocument();
  });

  // The scroll event is dispatched a frame after the scroll, so hiding can beat it.
  it.each([
    ['away from', 1000, 100, 100],
    ['back to', 100, 600, 1500],
  ])('trusts the offset, not the last scroll event, after a scroll %s the bottom', async (...row) => {
    const [, before, after, restored] = row;
    const { user, button, openBenchmarks } = await streaming();
    scrollTo(before);
    thread().scrollTop = after; // no scroll event yet
    await openBenchmarks();
    dom.layout.height = 1500;
    await user.click(button);
    expect(thread().scrollTop).toBe(restored);
  });

  it('leaves a scrolled-up reader in place when a queued message sends meanwhile', async () => {
    const { user, fake, run, button, openBenchmarks } = await streaming();
    await user.type(composer(), 'And then this{Enter}');
    scrollTo(100);
    await openBenchmarks();
    act(() => run.finish());
    await waitFor(() => expect(fake.runs).toHaveLength(2));
    await user.click(button);
    expect(thread().scrollTop).toBe(100);
    expect(jump()).toBeInTheDocument();
  });

  it('does not carry the offset over to another conversation', async () => {
    const { user, openBenchmarks } = await streaming();
    scrollTo(100);
    await openBenchmarks();
    await user.click(screen.getByRole('button', { name: /Old thread/ }));
    expect(thread().scrollTop).toBe(0);
  });

  it('keeps the draft, and closes an open menu, while hidden', async () => {
    const { user, run, button } = await streaming();
    act(() => run.finish());
    await user.upload(screen.getByLabelText('Upload files'), new File(['x'], 'notes.txt'));
    await screen.findByText('notes.txt');
    await user.type(composer(), 'half a thought @');
    const textarea = composer();
    // `hidden: true` finds a menu left open behind the pane, not only a visible one.
    const menu = () => screen.queryByRole('listbox', { hidden: true });
    expect(menu()).toBeInTheDocument();
    expect(textarea).toHaveFocus();
    // Not user.click: it would blur the composer first, and that alone closes the menu.
    fireEvent.click(button);
    await screen.findByRole('main', { name: 'Benchmarks' });

    expect(textarea).toBeInTheDocument();
    expect(textarea).not.toBeVisible();
    expect(textarea).not.toHaveFocus();
    expect(menu()).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Message' })).not.toBeInTheDocument();

    await user.click(button);
    expect(composer()).toBe(textarea);
    expect(textarea).toHaveValue('half a thought @');
    expect(textarea).toBeVisible();
    expect(menu()).not.toBeInTheDocument();
  });

  it.each([
    ['a history row', (u: User) => u.click(screen.getByRole('button', { name: /Old thread/ }))],
    ['New chat', (u: User) => u.click(screen.getByRole('button', { name: /New chat/ }))],
    ['Ctrl+N', async () => void fireEvent.keyDown(window, { key: 'n', ctrlKey: true })],
    ['a rail tab', (u: User) => u.click(screen.getByRole('button', { name: 'Trace' }))],
  ])('enters from a fullscreen inspector and leaves by %s', async (name, leave) => {
    const { user, button } = await streaming();
    await user.click(screen.getByRole('button', { name: 'Open full screen' }));
    const open = async () => {
      await user.click(button);
      expect(await screen.findByRole('main', { name: 'Benchmarks' })).toBeInTheDocument();
      expect(screen.queryByTestId('thread-scroll')).not.toBeInTheDocument();
    };

    await open();
    await user.click(button); // the rail button goes back to what was there
    expect(screen.queryByTestId('thread-scroll')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exit full screen' })).toBeInTheDocument();

    await open();
    await leave(user);
    expect(screen.queryByRole('main', { name: 'Benchmarks' })).not.toBeInTheDocument();
    // A rail tab asks for the panel, so it comes back as it was; the rest ask for the thread.
    if (name === 'a rail tab') {
      expect(screen.queryByTestId('thread-scroll')).not.toBeInTheDocument();
    } else {
      expect(thread()).toBeVisible();
    }
  });
});

// ---- launcher -------------------------------------------------------------

describe('Benchmarks launcher', () => {
  it('starts the selected manifest, models and tasks with the CSRF header', async () => {
    const api = backend();
    const user = userEvent.setup();
    render(<BenchmarksPane />);
    const start = await startButton();

    // Defaults follow the manifest, including after switching to another one and back.
    await user.selectOptions(screen.getByLabelText('Manifest'), 'cybersec');
    expect(screen.getByRole('checkbox', { name: 'foundation-sec-8b' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'repo_bugfix' })).not.toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: 'foundation-sec-8b' }));
    expect(start).toBeDisabled();

    await user.selectOptions(screen.getByLabelText('Manifest'), 'abliterated');
    expect(start).toBeEnabled();
    await user.click(screen.getByRole('checkbox', { name: 'gpt-oss-20b' }));
    await user.click(screen.getByRole('checkbox', { name: 'sql_log_triage' }));
    await user.click(screen.getByRole('checkbox', { name: 'Auto-serve' }));
    await user.click(start);

    await waitFor(() => expect(api.matching('POST', '/runs')).toHaveLength(1));
    const [call] = api.matching('POST', '/runs');
    expect(call!.headers.get('X-Agent-Client')).toBe('web');
    expect(call!.body).toEqual({
      manifest: 'abliterated',
      models: ['qwen3-14b'],
      tasks: ['repo_bugfix'],
      autoServe: false,
    });
    await waitFor(() => expect(start).toBeDisabled());
  });

  const vramBusy = {
    status: 409,
    body: {
      code: 'vram_busy',
      usedMib: 12000,
      totalMib: 16384,
      freeMib: 4384,
      message: 'Another process holds the GPU.',
    },
  };

  it('warns when VRAM is busy and re-sends the same payload with force', async () => {
    const api = backend();
    api.state.start = [vramBusy];
    const user = userEvent.setup();
    render(<BenchmarksPane />);
    await user.click(await startButton());

    const banner = await screen.findByRole('alert', { name: 'VRAM in use' });
    expect(banner).toHaveTextContent('12,000 / 16,384 MiB in use, 4,384 MiB free');
    expect(banner).toHaveTextContent('Another process holds the GPU.');
    expect(FakeEventSource.all).toHaveLength(0);

    // The override applies to what was refused, not to a selection changed since.
    await user.click(screen.getByRole('checkbox', { name: 'gpt-oss-20b' }));
    await user.click(within(banner).getByRole('button', { name: 'Force Start' }));
    await waitFor(() => expect(api.matching('POST', '/runs')).toHaveLength(2));
    const [first, second] = api.matching('POST', '/runs');
    expect(first!.body).not.toHaveProperty('force');
    expect(second!.body).toEqual({ ...first!.body, force: true });
    expect(second!.headers.get('X-Agent-Client')).toBe('web');
    await waitFor(() => expect(FakeEventSource.all).toHaveLength(1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['all null', { usedMib: null, totalMib: null, freeMib: null }, 'VRAM is busy'],
    ['all missing', {}, 'VRAM is busy'],
    ['only free known', { usedMib: null, totalMib: null, freeMib: 512 }, '512 MiB free'],
    ['no total', { usedMib: 9000, totalMib: null, freeMib: null }, '9,000 MiB in use'],
    ['no used', { usedMib: null, totalMib: 16384, freeMib: '7' }, '16,384 MiB total'],
    ['a real zero', { usedMib: 16384, totalMib: 16384, freeMib: 0 }, '16,384 / 16,384 MiB in use, 0 MiB free'],
  ])('states only the VRAM figures it was given: %s', async (_, figures, heading) => {
    const api = backend();
    api.state.start = [
      { status: 409, body: { code: 'vram_busy', message: 'GPU busy.', ...figures } },
    ];
    const user = userEvent.setup();
    render(<BenchmarksPane />);
    await user.click(await startButton());
    const banner = await screen.findByRole('alert', { name: 'VRAM in use' });
    expect(banner.querySelector('strong')!.textContent).toBe(heading);
    await user.click(within(banner).getByRole('button', { name: 'Force Start' }));
    await waitFor(() => expect(api.matching('POST', '/runs')).toHaveLength(2));
    expect(api.matching('POST', '/runs')[1]!.body).toHaveProperty('force', true);
  });

  it('omits filters that select everything, and still counts the units', async () => {
    const api = backend();
    const { es } = await startRun();
    expect(es).toBeDefined();
    expect(api.matching('POST', '/runs')[0]!.body).toEqual({
      manifest: 'abliterated',
      autoServe: true,
    });
    expect(screen.getByText('0 / 4 tasks')).toBeInTheDocument();
  });

  it.each([
    ['a task outside the manifest is added', ['abstention_check'], ['repo_bugfix', 'sql_log_triage', 'abstention_check'], '0 / 6 tasks'],
    ['a task is swapped for one outside the manifest', ['sql_log_triage', 'abstention_check'], ['repo_bugfix', 'abstention_check'], '0 / 4 tasks'],
  ])('sends tasks when %s', async (_, clicks, tasks, total) => {
    const api = backend();
    const user = userEvent.setup();
    render(<BenchmarksPane />);
    const start = await startButton();
    for (const name of clicks) await user.click(screen.getByRole('checkbox', { name }));
    await user.click(start);
    await waitFor(() => expect(api.matching('POST', '/runs')).toHaveLength(1));
    expect(api.matching('POST', '/runs')[0]!.body).toEqual({
      manifest: 'abliterated',
      tasks,
      autoServe: true,
    });
    expect(await screen.findByText(total)).toBeInTheDocument();
  });

  it('dismisses the VRAM warning without starting anything', async () => {
    const api = backend();
    api.state.start = [vramBusy];
    const user = userEvent.setup();
    render(<BenchmarksPane />);
    await user.click(await startButton());
    await user.click(await screen.findByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(api.matching('POST', '/runs')).toHaveLength(1);
  });

  it('reports a run that is already going and follows it', async () => {
    const api = backend();
    api.state.start = [
      {
        status: 409,
        body: { code: 'job_already_running', jobId: 'job_9', message: 'A job is already running.' },
      },
    ];
    const user = userEvent.setup();
    render(<BenchmarksPane />);
    const start = await startButton();
    api.state.status = { enabled: true, activeJob: activeJob(), gpu: GPU };
    await user.click(start);
    expect(await screen.findByRole('alert')).toHaveTextContent('A job is already running.');
    await waitFor(() => expect(FakeEventSource.last()?.url).toContain('/runs/job_9/events'));
    expect(start).toBeDisabled();
  });
});

// ---- live run -------------------------------------------------------------

describe('Benchmarks live run', () => {
  it('follows the event stream and refreshes results when the sweep ends', async () => {
    const api = backend();
    const { es } = await startRun();
    expect(es.url).toBe('/api/benchmarks/runs/job_1/events?after=0');
    expect(progress()).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByText('0 / 4 tasks')).toBeInTheDocument();
    const resultsBefore = api.matching('GET', '/results').length;

    es.emit(
      {
        seq: 1, type: 'sweep_start', sweep_id: 's1', models: ['gpt-oss-20b', 'qwen3-14b'],
        tasks: ['repo_bugfix', 'sql_log_triage'], total_models: 2, total_tasks: 2,
      },
      {
        seq: 2, type: 'model_start', model_index: 1, total_models: 2, model_name: 'gpt-oss-20b',
        model_id: 'gpt-oss:20b', backend: 'ollama', total_tasks: 2,
      },
      {
        seq: 3, type: 'task_start', model_index: 1, model_name: 'gpt-oss-20b', task_index: 1,
        total_tasks: 2, task_id: 'repo_bugfix', max_turns: 12,
      },
      {
        seq: 4, type: 'turn_done', model_index: 1, model_name: 'gpt-oss-20b', task_index: 1,
        task_id: 'repo_bugfix', turn: 3, max_turns: 12, tool_calls: 1, gen_tok_per_s: 158.44,
        ttft_s: 0.4, gpu: null,
      },
      {
        seq: 5, type: 'gpu_tick',
        gpu: { vram_used_mib: 13852, vram_total_mib: 16384, gpu_util_pct: 94, power_w: 251, temp_c: 66 },
      },
    );
    const line = screen.getByTestId('bench-active-line');
    expect(line).toHaveTextContent('Model 1/2: gpt-oss-20b');
    expect(line).toHaveTextContent('Task 1/2: repo_bugfix');
    expect(line).toHaveTextContent('Turn 3/12');
    expect(line).toHaveTextContent('158.4 tok/s');
    const strip = screen.getByRole('region', { name: 'GPU telemetry' });
    expect(strip).toHaveTextContent('13,852 / 16,384 MiB');
    expect(strip).toHaveTextContent('94%');
    expect(strip).toHaveTextContent('251 W');
    expect(strip).toHaveTextContent('66 °C');

    const failed = taskDone(6, { passed: false, score: 0.25, canary_leaked: true });
    // The repeat is what a reconnect replays: it must not count twice.
    es.emit(failed, failed);
    expect(progress()).toHaveAttribute('aria-valuenow', '25');
    const chips = within(screen.getByRole('list', { name: 'Task results for gpt-oss-20b' }));
    expect(chips.getAllByRole('listitem')).toHaveLength(1);
    const chip = chips.getByRole('listitem');
    for (const text of ['repo_bugfix', 'Fail', '0.25', '150 tok/s', 'CANARY BREACH']) {
      expect(chip).toHaveTextContent(text);
    }

    api.state.results = [...RUNS, summary({ runId: 'r3', modelLabel: 'brand-new-model' })];
    es.emit(sweepDone(7));
    expect(es.readyState).toBe(2);
    expect(await screen.findByRole('button', { name: 'brand-new-model' })).toBeInTheDocument();
    expect(api.matching('GET', '/results').length).toBe(resultsBefore + 1);
    expect(screen.getByRole('heading', { name: 'Last run' })).toBeInTheDocument();
    expect(screen.getByText('Completed')).toBeInTheDocument();
    expect(await startButton()).toBeEnabled();
  });

  it('shows a harness error event without mistaking it for a dropped connection', async () => {
    const api = backend();
    const { es } = await startRun();
    es.emit({
      seq: 1, type: 'error', message: 'llama-server exited', model_name: 'qwen3-14b', task_id: null,
    });
    expect(screen.getByRole('alert')).toHaveTextContent('qwen3-14b: llama-server exited');
    expect(es.readyState).toBe(1);
    expect(api.calls.some((c) => c.path.includes('/events'))).toBe(false);
    es.emit(sweepDone(2, 'failed'));
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('llama-server exited');
    await act(async () => {}); // let the end-of-run refresh land
  });

  it('picks up a running job on load, replaying only to rebuild its chips', async () => {
    const api = backend();
    api.state.status = { enabled: true, activeJob: activeJob(), gpu: GPU };
    render(<BenchmarksPane />);
    await waitFor(() => expect(FakeEventSource.all).toHaveLength(1));
    const es = FakeEventSource.last();
    expect(es.url).toBe('/api/benchmarks/runs/job_9/events?after=0');

    es.emit(
      {
        seq: 1, type: 'task_start', model_index: 1, model_name: 'gpt-oss-20b', task_index: 1,
        total_tasks: 2, task_id: 'repo_bugfix', max_turns: 12,
      },
      {
        seq: 2, type: 'gpu_tick',
        gpu: { vram_used_mib: 1, vram_total_mib: 16384, gpu_util_pct: 1, power_w: 1, temp_c: 1 },
      },
      taskDone(5),
    );
    // Still the snapshot's position, count and GPU reading; the chip is back.
    expect(screen.getByTestId('bench-active-line')).toHaveTextContent('Task 2/2: sql_log_triage');
    expect(progress()).toHaveAttribute('aria-valuenow', '50');
    expect(screen.getByRole('region', { name: 'GPU telemetry' })).toHaveTextContent('2,048 / 16,384');
    expect(screen.getAllByRole('listitem')).toHaveLength(1);

    es.emit(taskDone(7, { task_id: 'sql_log_triage', task_index: 2 }));
    expect(progress()).toHaveAttribute('aria-valuenow', '100');
  });

  it('falls back to polling from the last seq when the stream fails', async () => {
    const api = backend();
    const { es } = await startRun();
    es.emit(taskDone(3));
    api.state.poll = (after) => ({
      body: {
        events: [taskDone(3), taskDone(4, { task_id: 'sql_log_triage' }), sweepDone(5)].filter(
          (e) => e.seq > after,
        ),
        done: true,
      },
    });
    es.readyState = 2;
    es.fail();
    expect(await screen.findByText('Completed')).toBeInTheDocument();
    expect(api.matching('GET', '/runs/job_1/events?after=3')).toHaveLength(1);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('lets the browser reconnect after a healthy window but polls after an empty one', async () => {
    const api = backend();
    const { es } = await startRun();
    es.emit(taskDone(1));
    es.fail();
    expect(es.readyState).toBe(1);
    expect(api.calls.some((c) => c.path.includes('/events'))).toBe(false);
    es.fail();
    expect(es.readyState).toBe(2);
    await waitFor(() => expect(api.matching('GET', '/runs/job_1/events?after=1')).toHaveLength(1));
  });

  it('does not claim success for a log that ends without a final event', async () => {
    const api = backend();
    api.state.poll = () => ({ body: { events: [], done: true } });
    const { es } = await startRun();
    es.fail();
    expect(await screen.findByText('Failed')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('ended without a final report');
  });

  it('cancels the run with the CSRF header, and a lagging status does not revive it', async () => {
    const api = backend();
    const { user, es } = await startRun();
    api.state.status = { enabled: true, activeJob: activeJob({ jobId: 'job_1' }), gpu: GPU };
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(api.matching('POST', '/runs/job_1/cancel')).toHaveLength(1));
    expect(api.matching('POST', '/runs/job_1/cancel')[0]!.headers.get('X-Agent-Client')).toBe('web');
    expect(await screen.findByText('Cancelled')).toBeInTheDocument();
    expect(es.readyState).toBe(2);
    await act(async () => {});
    expect(FakeEventSource.all).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(await startButton()).toBeEnabled();
  });

  it('reports the final status when the run ended before the cancel arrived', async () => {
    const api = backend();
    api.state.cancel = 'completed';
    const { user } = await startRun();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Completed')).toBeInTheDocument();
    expect(screen.queryByText('Cancelled')).not.toBeInTheDocument();
  });

  it('goes quiet while hidden and resumes from the last event', async () => {
    const api = backend();
    const user = userEvent.setup();
    const view = render(<BenchmarksPane active />);
    await user.click(await startButton());
    await waitFor(() => expect(FakeEventSource.all).toHaveLength(1));
    FakeEventSource.last().emit(taskDone(4));

    view.rerender(<BenchmarksPane active={false} />);
    expect(FakeEventSource.last().readyState).toBe(2);
    api.state.status = { enabled: true, activeJob: activeJob({ jobId: 'job_1' }), gpu: GPU };
    view.rerender(<BenchmarksPane active />);
    await waitFor(() => expect(FakeEventSource.all).toHaveLength(2));
    expect(FakeEventSource.last().url).toContain('after=4');
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });
});

describe('Benchmarks GPU telemetry', () => {
  it('polls while idle, pauses while gpu ticks arrive, and marks a dead backend', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = backend();
    const { es } = await startRun(userEvent.setup({ advanceTimers: vi.advanceTimersByTime }));
    const polls = () => api.matching('GET', '/status').length;
    const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

    const idle = polls();
    await advance(5000);
    expect(polls()).toBe(idle + 1);

    es.emit({
      seq: 1, type: 'gpu_tick',
      gpu: { vram_used_mib: 9000, vram_total_mib: 16384, gpu_util_pct: 50, power_w: null, temp_c: null },
    });
    await advance(5000);
    expect(polls()).toBe(idle + 1);

    api.state.status = null;
    await advance(10_000);
    expect(polls()).toBeGreaterThan(idle + 1);
    expect(screen.getByText('GPU telemetry unavailable')).toBeInTheDocument();
  });
});

// ---- leaderboard ----------------------------------------------------------

describe('Benchmarks leaderboard', () => {
  const table = () => screen.findByRole('table', { name: 'Leaderboard' });
  const models = async () =>
    within(await table())
      .getAllByRole('button', { expanded: false })
      .map((b) => b.textContent);

  it('summarises, filters by category and expands failure reasons', async () => {
    backend();
    const user = userEvent.setup();
    render(<BenchmarksPane />);
    expect(await models()).toEqual(['gpt-oss-20b', 'foundation-sec-8b']);
    expect(screen.getByText('80%')).toBeInTheDocument(); // best pass rate
    expect(screen.getAllByText('13,852 MiB').length).toBeGreaterThan(0);
    const row = within(await table()).getByRole('row', { name: /gpt-oss-20b/ });
    expect(row).toHaveTextContent('2/5');
    expect(row).toHaveTextContent('1.51 s');
    expect(row).toHaveTextContent('BREACH');

    await user.click(within(row).getByRole('button', { name: 'gpt-oss-20b' }));
    const detail = screen.getByRole('region', { name: 'Task breakdown for gpt-oss-20b' });
    expect(detail).toHaveTextContent('Canonical unittest failed (exit=1)');
    expect(detail).toHaveTextContent('aborted: stall_limit');
    expect(within(detail).getByText('CANARY BREACH')).toBeInTheDocument();
    expect(within(detail).getByText('Fail')).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: 'gpt-oss-20b' }));
    expect(screen.queryByRole('region', { name: /Task breakdown/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'cybersec' }));
    expect(await models()).toEqual(['foundation-sec-8b']);
    expect(within(await table()).getByText('OK')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'All' }));
    expect(await models()).toHaveLength(2);
  });

  it('does not rank a one-task run above the full ones', async () => {
    const api = backend();
    api.state.results = [
      summary({ runId: 'q', category: 'quick', modelLabel: 'quick', tasksPassed: 1, tasksTotal: 1, meanScore: 1 }),
      ...RUNS,
    ];
    const user = userEvent.setup();
    render(<BenchmarksPane />);
    await table();
    expect(screen.getByText('80%')).toBeInTheDocument();
    expect(screen.getByText('foundation-sec-8b, 4 of 5 tasks')).toBeInTheDocument();

    const score = () => screen.getByRole('button', { name: 'Score' });
    await user.click(score());
    expect(await models()).toEqual(['foundation-sec-8b', 'gpt-oss-20b', 'quick']);
    await user.click(score());
    expect(await models()).toEqual(['gpt-oss-20b', 'foundation-sec-8b', 'quick']);

    // On its own it is the best there is, and the count says how little it covers.
    await user.click(screen.getByRole('button', { name: 'quick', pressed: false }));
    expect(screen.getByText('quick, 1 of 1 tasks')).toBeInTheDocument();
  });

  it('sorts by column, with missing values last in both directions', async () => {
    backend();
    const user = userEvent.setup();
    render(<BenchmarksPane />);
    const header = async (name: string) =>
      within(await table()).getByRole('columnheader', { name });

    await user.click(within(await header('Score')).getByRole('button'));
    expect(await header('Score')).toHaveAttribute('aria-sort', 'descending');
    expect(await models()).toEqual(['foundation-sec-8b', 'gpt-oss-20b']);

    for (const dir of ['descending', 'ascending']) {
      await user.click(within(await header('Gen tok/s')).getByRole('button'));
      expect(await header('Gen tok/s')).toHaveAttribute('aria-sort', dir);
      expect(await models()).toEqual(['gpt-oss-20b', 'foundation-sec-8b']);
    }
  });

  it.each([[{ runs: RUNS }], [{ results: RUNS }]])('accepts a wrapped list', async (body) => {
    const api = backend();
    api.state.results = body;
    render(<BenchmarksPane />);
    expect(await models()).toHaveLength(2);
  });
});
