/**
 * Dev-only fake backend for visual work: `npm run dev:web`, then open `/?mock=1`.
 *
 * Loaded exclusively through a dynamic import behind `import.meta.env.DEV` (see main.tsx), so
 * Vite drops it from production bundles. It deliberately does NOT import vitest (unlike
 * __tests__/fakeRuntime.ts) and runs on real wall-clock timers, so `at` stamps are real and the
 * run ledger shows plausible elapsed figures.
 *
 * Scenarios are picked by keyword in the prompt:
 *   (default)  reasoning -> 2 tools -> streamed markdown answer with a table -> usage -> done
 *   "approve"  approval_required; the run is parked until `approve()` resumes (or denies) it
 *   "fail"     a tool times out, then `error` + `done{failed}`
 *   "local"    a local multi-round run: reasoning, read_file, reasoning, patch_file, a run_tests
 *              approval, then the answer, with the local backend's timing figures
 *   "slow"     ~20 s of streamed text, for scroll / "Jump to latest" testing
 */
import type { AgentRuntime, RunHandlers } from '../features/agent-chat/runtime/adapter.ts';
import type { AgentInfo, ConversationSummary, ModelsResponse } from '../features/agent-chat/runtime/api.ts';
import type { UiEvent } from '../features/agent-chat/runtime/events.ts';
import type { AgentTurn, Turn } from '../features/agent-chat/types.ts';

/** UiEvent minus the fields the runner stamps (distributive so each member keeps its own shape). */
type Draft<T> = T extends unknown ? Omit<T, 'seq' | 'at'> : never;
type DraftEvent = Draft<UiEvent>;

/** One scripted step: wait, then either emit an event or park until approval. */
type Step = { wait: number; emit: DraftEvent } | { wait: number; park: 'approval' };

const AGENT: AgentInfo = {
  name: 'Meridian Desk',
  version: '12',
  description:
    'Research desk for portfolio questions. Searches your notes, pulls market prices and drafts short reports.',
  model: 'gpt-5.1',
  tools: [
    { type: 'function', label: 'vault_search' },
    { type: 'function', label: 'query_prices' },
    { type: 'function', label: 'summarize_filing' },
    { type: 'mcp', label: 'send_report' },
  ],
};

const MODELS: ModelsResponse = {
  defaultModel: 'foundry',
  models: [
    {
      id: 'foundry',
      label: 'Foundry Agent',
      backend: 'foundry',
      category: 'cloud',
      supportsFiles: true,
      supportsVault: true,
      defaultVault: true,
    },
    {
      id: 'qwen3-coder-30b',
      label: 'Qwen3-Coder 30B-A3B',
      backend: 'local',
      category: 'coding',
      supportsFiles: false,
      supportsVault: true,
      defaultVault: true,
    },
    {
      id: 'foundation-sec-8b',
      label: 'Foundation-Sec 8B',
      backend: 'local',
      category: 'cybersec',
      supportsFiles: false,
      supportsVault: true,
      defaultVault: false,
    },
    {
      id: 'qwen3guard-4b',
      label: 'Qwen3Guard 4B',
      backend: 'local',
      category: 'guardrail',
      supportsFiles: false,
      supportsVault: false,
      defaultVault: false,
    },
  ],
};

const now = () => Date.now() / 1000;
const ago = (hours: number) => now() - hours * 3600;

const CONVERSATIONS: ConversationSummary[] = [
  { id: 'mock_c1', title: 'Why did the energy basket lag?', createdAt: ago(0.5), model: 'foundry', backend: 'foundry', vaultTools: true },
  { id: 'conv_local_mock1', title: 'Refactor SSE reconnect loop', createdAt: ago(1.5), model: 'qwen3-coder-30b', backend: 'local', vaultTools: true },
  { id: 'mock_c2', title: 'Summarize the latest 10-K for ACME', createdAt: ago(3), model: 'foundry', backend: 'foundry', vaultTools: true },
  { id: 'mock_c3', title: 'Rebalance drift check', createdAt: ago(26), model: 'foundry', backend: 'foundry', vaultTools: true },
  { id: 'mock_c4', title: 'Q3 exposure by sector', createdAt: ago(80), model: 'foundry', backend: 'foundry', vaultTools: true },
];

const ANSWER = `Energy lagged mainly because of **two** things:

- Crude fell 6.1% over the window while the basket carried a 38% weight in producers.
- Refiners rallied, but they were only 9% of the basket.

| Sleeve | Weight | Return |
| --- | ---: | ---: |
| Producers | 38% | -7.4% |
| Refiners | 9% | +4.2% |
| Services | 21% | -1.8% |

Rotating 5 points from producers to refiners would have cut the shortfall by roughly a third.`;

const SEEDED_THREAD: Turn[] = [
  { id: 'mu1', role: 'user', time: '09:12', text: 'Why did the energy basket lag?', files: [], context: [] },
  {
    id: 'ma1',
    role: 'agent',
    time: '09:12',
    status: 'completed',
    reasoning: { text: '', live: false },
    // Reloaded history has no timestamps, so the ledger shows only the time (by design).
    blocks: [
      { type: 'tool', id: 'mt1' },
      { type: 'text', text: ANSWER },
    ],
    tools: [
      { id: 'mt1', kind: 'function', name: 'query_prices', args: { basket: 'energy' }, output: { ok: true }, status: 'done' },
    ],
    approvals: [],
    consents: [],
    text: ANSWER,
    citations: [],
    rounds: [],
  } satisfies AgentTurn,
];

const LOCAL_SEEDED_THREAD: Turn[] = [
  { id: 'mlu1', role: 'user', time: '08:40', text: 'Refactor the SSE reconnect loop to guard against duplicate seqs.', files: [], context: [] },
  {
    id: 'mla1',
    role: 'agent',
    time: '08:40',
    status: 'completed',
    reasoning: { text: '', live: false },
    blocks: [{ type: 'text', text: 'Keep a `lastSeq` cursor outside the reconnect handler and ignore any event with `ev.seq <= lastSeq`.' }],
    tools: [],
    approvals: [],
    consents: [],
    text: 'Keep a `lastSeq` cursor outside the reconnect handler and ignore any event with `ev.seq <= lastSeq`.',
    citations: [],
    rounds: [],
  } satisfies AgentTurn,
];

/** Split text into chunks of roughly `n` words, keeping whitespace so Markdown survives. */
function chunk(text: string, n: number): string[] {
  const words = text.match(/\S+\s*/g) ?? [];
  const out: string[] = [];
  for (let i = 0; i < words.length; i += n) out.push(words.slice(i, i + n).join(''));
  return out;
}

const reasoningSteps = (summary: string, totalMs: number): Step[] => {
  const parts = chunk(summary, 4);
  return parts.map((delta) => ({
    wait: totalMs / parts.length,
    emit: { type: 'reasoning_delta', delta } as DraftEvent,
  }));
};

const textSteps = (text: string, totalMs: number, words = 3): Step[] => {
  const parts = chunk(text, words);
  return parts.map((delta) => ({
    wait: totalMs / parts.length,
    emit: { type: 'text_delta', itemId: 'msg_1', delta } as DraftEvent,
  }));
};

const tool = (id: string, name: string, args: unknown, ms: number, output: unknown): Step[] => [
  { wait: 150, emit: { type: 'tool_started', id, kind: 'function', name, args } },
  { wait: ms, emit: { type: 'tool_completed', id, status: 'done', output } },
];

const usage = (input: number, output: number): Step => ({
  wait: 100,
  emit: { type: 'usage', input, output, reasoning: 180 },
});

const done: Step = { wait: 80, emit: { type: 'done', status: 'completed' } };

function longAnswer(): string {
  const para = (i: number) =>
    `Section ${i}. The desk compared realised volatility, drawdown and carry across the sleeves and found that dispersion widened as the window progressed, which is why the aggregate figure hides most of the story.`;
  return Array.from({ length: 22 }, (_, i) => para(i + 1)).join('\n\n');
}

const roundUsage = (input: number, output: number, genMs: number, ttftMs: number): Step => ({
  wait: 100,
  emit: { type: 'usage', input, output, reasoning: null, genMs, promptMs: ttftMs - 40, ttftMs, cached: 0 },
});

/** A local run of several model rounds, ending in a `run_tests` approval like the gateway's. */
function localScript(): { head: Step[]; approved: Step[]; denied: Step[] } {
  const think = (text: string): Step[] => [
    ...reasoningSteps(text, 900),
    { wait: 80, emit: { type: 'reasoning_done' } },
  ];
  const call = (id: string, name: string, args: unknown, round: Step, output: string): Step[] => [
    { wait: 150, emit: { type: 'tool_started', id, kind: 'function', name, args } },
    round,
    { wait: 600, emit: { type: 'tool_completed', id, status: 'done', output } },
  ];
  const args = JSON.stringify({ command: 'python -I -m pytest -q', changed_files: ['pricing.py'] });
  return {
    head: [
      ...think('The discount looks wrong. Read the pricing module first.'),
      ...call('call_read', 'read_file', { path: 'pricing.py' }, roundUsage(2100, 180, 2400, 620), 'def total(...)'),
      ...think('The discount is applied twice. Patch it.'),
      ...call('call_patch', 'patch_file', { path: 'pricing.py' }, roundUsage(2600, 240, 3100, 240), 'patched'),
      {
        wait: 300,
        emit: { type: 'approval_required', id: 'apr_1', name: 'run_tests', server: 'workspace', args },
      },
      roundUsage(2900, 60, 800, 230),
      { wait: 0, park: 'approval' },
    ],
    approved: [
      { wait: 150, emit: { type: 'tool_started', id: 'call_test', kind: 'mcp', name: 'run_tests', server: 'workspace', args } },
      { wait: 900, emit: { type: 'tool_completed', id: 'call_test', status: 'done', output: '{"ok": true}' } },
      ...textSteps('Fixed the double discount in `pricing.py`. The tests pass.', 900),
      roundUsage(3050, 90, 1150, 260),
      done,
    ],
    denied: [
      ...textSteps('I patched `pricing.py` but did not run the tests.', 700),
      roundUsage(2980, 40, 520, 250),
      done,
    ],
  };
}

/** Scenario script for a prompt. `approval` is the tail played after the user decides. */
function scriptFor(prompt: string): { head: Step[]; approved?: Step[]; denied?: Step[] } {
  const p = prompt.toLowerCase();
  const reasoning = reasoningSteps(
    '**Planning the lookup.** Start with the vault notes on the basket, then pull prices for the window and compare sleeve returns.',
    2100,
  );

  if (p.includes('local')) return localScript();

  if (p.includes('approve')) {
    return {
      head: [
        ...reasoningSteps('**Drafting the report.** Sending it needs your sign-off first.', 1200),
        { wait: 100, emit: { type: 'reasoning_done' } },
        {
          wait: 200,
          emit: {
            type: 'approval_required',
            id: 'appr_1',
            name: 'send_report',
            server: 'mail',
            args: { to: 'pm@example.com', subject: 'Energy basket review' },
          },
        },
        { wait: 0, park: 'approval' },
      ],
      approved: [
        ...tool('t_send', 'send_report', { to: 'pm@example.com' }, 1400, { sent: true }),
        ...textSteps('Done. The report was sent to pm@example.com.', 700),
        usage(980, 140),
        done,
      ],
      denied: [...textSteps('Understood. I did not send the report.', 500), usage(620, 60), done],
    };
  }

  if (p.includes('fail')) {
    return {
      head: [
        ...reasoning,
        { wait: 100, emit: { type: 'reasoning_done' } },
        { wait: 150, emit: { type: 'tool_started', id: 't_fail', kind: 'function', name: 'query_prices', args: { basket: 'energy' } } },
        { wait: 1800, emit: { type: 'tool_completed', id: 't_fail', status: 'failed', error: 'timed out after 60s' } },
        { wait: 200, emit: { type: 'error', message: 'The price service did not respond in time.', retryable: true } },
        { wait: 50, emit: { type: 'done', status: 'failed', reason: 'tool timeout' } },
      ],
    };
  }

  if (p.includes('slow')) {
    return {
      head: [
        ...reasoning,
        { wait: 100, emit: { type: 'reasoning_done' } },
        ...tool('t_a', 'vault_search', { query: 'energy basket' }, 1200, { hits: 4 }),
        // ~20 s of streamed text so the scroll pin / "Jump to latest" can be exercised.
        ...textSteps(longAnswer(), 20000, 4),
        usage(3100, 1450),
        done,
      ],
    };
  }

  return {
    head: [
      ...reasoning,
      { wait: 100, emit: { type: 'reasoning_done' } },
      ...tool('t_a', 'vault_search', { query: 'energy basket underperformance' }, 1300, { hits: 4 }),
      ...tool('t_b', 'query_prices', { basket: 'energy', window: '90d' }, 1400, { rows: 90 }),
      ...textSteps(ANSWER, 3200),
      usage(1840, 420),
      done,
    ],
  };
}

interface MockRun {
  id: string;
  log: UiEvent[];
  handlers: RunHandlers | null;
  timers: Set<number>;
  finished: boolean;
  resume: ((approved: boolean) => void) | null;
}

export function createMockRuntime(): AgentRuntime {
  const runs = new Map<string, MockRun>();
  const conversations = [...CONVERSATIONS];
  const threads: Record<string, Turn[]> = {
    mock_c1: SEEDED_THREAD,
    conv_local_mock1: LOCAL_SEEDED_THREAD,
  };
  let runCounter = 0;
  let convCounter = 0;
  let lastAt = 0;

  const emit = (run: MockRun, d: DraftEvent) => {
    // Wall clock, but strictly increasing so the ledger never shows negative gaps.
    lastAt = Math.max(now(), lastAt + 0.001);
    const ev = { ...d, seq: run.log.length + 1, at: lastAt } as UiEvent;
    run.log.push(ev);
    run.handlers?.onEvent(ev);
    if (ev.type === 'done') {
      run.finished = true;
      run.handlers?.onEnd();
    }
  };

  const play = (run: MockRun, steps: Step[], onPark?: () => void) => {
    const next = (i: number) => {
      const step = steps[i];
      if (!step || run.finished) return;
      const t = window.setTimeout(() => {
        run.timers.delete(t);
        if ('park' in step) {
          onPark?.();
          return;
        }
        emit(run, step.emit);
        next(i + 1);
      }, step.wait);
      run.timers.add(t);
    };
    next(0);
  };

  return {
    getAgent: async () => AGENT,
    listModels: async () => MODELS,
    listConversations: async () => [...conversations],
    createConversation: async (title, options) => {
      const opt = options?.model ? MODELS.models.find((m) => m.id === options.model) : undefined;
      const isLocal = opt?.backend === 'local';
      const id = isLocal
        ? `conv_local_mock${(convCounter += 1)}`
        : `mock_new${(convCounter += 1)}`;
      conversations.unshift({
        id,
        title: title ?? 'Untitled',
        createdAt: now(),
        model: opt?.id ?? options?.model ?? 'foundry',
        backend: isLocal ? 'local' : 'foundry',
        vaultTools: options?.vaultTools ?? opt?.defaultVault ?? true,
      });
      return id;
    },
    loadThread: async (id) => threads[id] ?? [],
    activeRun: async () => null,
    startTurn: async (convId, text) => {
      const run: MockRun = {
        id: `mock_run_${(runCounter += 1)}`,
        log: [],
        handlers: null,
        timers: new Set(),
        finished: false,
        resume: null,
      };
      runs.set(run.id, run);
      const script = scriptFor(text);
      emit(run, { type: 'run_started', responseId: `resp_${run.id}`, conversationId: convId });
      play(run, script.head, () => {
        // Approval parked: approve() picks the matching tail script and plays it.
        run.resume = (ok) => {
          run.resume = null;
          play(run, (ok ? script.approved : script.denied) ?? []);
        };
      });
      return { runId: run.id };
    },
    events: (runId, afterSeq, handlers) => {
      const run = runs.get(runId);
      if (!run) return { close: () => {} };
      run.handlers = handlers;
      // Replay anything emitted before the subscription (matches the real backend's log replay).
      queueMicrotask(() => {
        run.log.filter((e) => e.seq > afterSeq).forEach(handlers.onEvent);
        if (run.finished) handlers.onEnd();
      });
      return { close: () => void (run.handlers = null) };
    },
    cancel: async (runId) => {
      const run = runs.get(runId);
      if (!run) return;
      run.timers.forEach((t) => window.clearTimeout(t));
      run.timers.clear();
      run.finished = true;
    },
    approve: async (runId, approvalId, ok) => {
      const run = runs.get(runId);
      if (run) emit(run, { type: 'approval_resolved', id: approvalId, approved: ok, source: 'web' });
      run?.resume?.(ok);
    },
    uploadFile: async (file) => ({ id: `mock_file_${file.name}`, filename: file.name, bytes: file.size }),
  };
}
