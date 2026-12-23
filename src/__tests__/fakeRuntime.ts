import { vi } from 'vitest';
import type { AgentInfo, ConversationSummary, ModelsResponse } from '../features/agent-chat/runtime/api.ts';
import type { AgentRuntime, RunHandlers } from '../features/agent-chat/runtime/adapter.ts';
import type { UiEvent } from '../features/agent-chat/runtime/events.ts';
import type { Turn } from '../features/agent-chat/types.ts';

/** Distributive Omit so each union member keeps its own fields. */
type Draft<T> = T extends unknown ? Omit<T, 'seq' | 'at'> : never;
export type DraftEvent = Draft<UiEvent>;

export interface FakeRun {
  runId: string;
  convId: string;
  text: string;
  files: { id: string; filename: string }[];
  log: UiEvent[];
  handlers: RunHandlers | null;
  cancelled: boolean;
  /** Append events and deliver them to the subscriber (like the SSE stream would). */
  emit: (...evs: DraftEvent[]) => void;
  /** Deliver the terminal event and close the stream. */
  finish: (status?: 'completed' | 'failed' | 'cancelled' | 'incomplete') => void;
}

/** Test-only stand-in for the HTTP backend: scripted, in-memory, no network. */
export function createFakeRuntime(
  init: {
    agent?: AgentInfo | Error;
    models?: ModelsResponse | null | Error;
    conversations?: ConversationSummary[];
    threads?: Record<string, Turn[]>;
    activeRuns?: Record<string, { id: string; log: DraftEvent[] }>;
  } = {},
) {
  const runs: FakeRun[] = [];
  const conversations = [...(init.conversations ?? [])];
  const threads = init.threads ?? {};
  let runCounter = 0;
  let convCounter = 0;
  const clock = { t: 1_700_000_000 };

  const makeRun = (
    convId: string,
    text: string,
    files: FakeRun['files'],
    runId?: string,
  ): FakeRun => {
    const run: FakeRun = {
      runId: runId ?? `run_${(runCounter += 1)}`,
      convId,
      text,
      files,
      log: [],
      handlers: null,
      cancelled: false,
      emit: (...evs) => {
        for (const e of evs) {
          clock.t += 0.5;
          const full = { ...e, seq: run.log.length + 1, at: clock.t } as UiEvent;
          run.log.push(full);
          run.handlers?.onEvent(full);
        }
      },
      finish: (status = 'completed') => {
        run.emit({ type: 'done', status });
        run.handlers?.onEnd();
      },
    };
    runs.push(run);
    return run;
  };

  const defaultAgent: AgentInfo = {
    name: 'Test Agent',
    description: 'Answers test questions.',
    model: 'gpt-test',
    tools: [{ type: 'mcp', label: 'docs' }],
  };

  const runtime: AgentRuntime = {
    getAgent: vi.fn(async () => {
      const a = init.agent ?? defaultAgent;
      if (a instanceof Error) throw a;
      return a;
    }),
    // Omit listModels when init.models isn't passed so existing Foundry-only tests stay unchanged.
    ...(init.models === undefined
      ? {}
      : {
          listModels: vi.fn(async () => {
            if (init.models instanceof Error) throw init.models;
            return init.models ?? null;
          }),
        }),
    listConversations: vi.fn(async () => [...conversations]),
    createConversation: vi.fn(
      async (title?: string, options?: { model?: string; vaultTools?: boolean }) => {
        const modelOpt =
          options?.model && init.models && !(init.models instanceof Error)
            ? init.models.models.find((m) => m.id === options.model)
            : undefined;
        const isLocal =
          modelOpt?.backend === 'local' ||
          Boolean(options?.model && options.model !== 'foundry');
        const id = isLocal
          ? `conv_local_new${(convCounter += 1)}`
          : `conv_new${(convCounter += 1)}`;
        conversations.unshift({
          id,
          title: title ?? 'Untitled',
          createdAt: clock.t,
          ...(options?.model
            ? {
                model: options.model,
                backend: isLocal ? 'local' : 'foundry',
                vaultTools: options.vaultTools,
              }
            : {}),
        });
        return id;
      },
    ),
    loadThread: vi.fn(async (id: string) => threads[id] ?? []),
    activeRun: vi.fn(async (id: string) => {
      const a = init.activeRuns?.[id];
      if (!a) return null;
      const run = makeRun(id, '', [], a.id);
      a.log.forEach((e, i) => run.log.push({ ...e, seq: i + 1, at: clock.t + i } as UiEvent));
      return { id: a.id };
    }),
    startTurn: vi.fn(async (convId, text, files) => {
      const run = makeRun(convId, text, files);
      return { runId: run.runId };
    }),
    events: vi.fn((runId: string, afterSeq: number, handlers: RunHandlers) => {
      const run = runs.find((r) => r.runId === runId)!;
      run.handlers = handlers;
      // Replay anything already in the log (reload / late subscribe), like the real backend.
      queueMicrotask(() => run.log.filter((e) => e.seq > afterSeq).forEach(handlers.onEvent));
      return { close: () => void (run.handlers = null) };
    }),
    cancel: vi.fn(async (runId: string) => {
      runs.find((r) => r.runId === runId)!.cancelled = true;
    }),
    approve: vi.fn(async () => {}),
    uploadFile: vi.fn(async (file: File) => ({
      id: `file-${file.name}`,
      filename: file.name,
      bytes: file.size,
    })),
  };

  return {
    runtime,
    runs,
    conversations,
    lastRun: () => runs[runs.length - 1]!,
    /** Register a server-side run by hand (what `activeRun` would hand back after a restart). */
    newRun: (convId: string, runId: string) => makeRun(convId, '', [], runId),
  };
}
