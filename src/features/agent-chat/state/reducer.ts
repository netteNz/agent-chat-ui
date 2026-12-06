import type { AgentTurn, CitationRecord, ToolRecord } from '../types.ts';
import type { UiEvent } from '../runtime/events.ts';

export function newAgentTurn(id: string, time: string): AgentTurn {
  return {
    id,
    role: 'agent',
    time,
    status: 'streaming',
    reasoning: { text: '', live: false },
    tools: [],
    approvals: [],
    consents: [],
    text: '',
    citations: [],
  };
}

const str = (v: string | null | undefined): string | undefined => v ?? undefined;

function upsertTool(tools: ToolRecord[], next: ToolRecord): ToolRecord[] {
  const i = tools.findIndex((t) => t.id === next.id);
  if (i < 0) return [...tools, next];
  const prev = tools[i]!;
  // tool_started can repeat (function_call added + done): keep progress, take newer args.
  const merged: ToolRecord = {
    ...prev,
    ...next,
    status: prev.status === 'running' ? next.status : prev.status,
    args: next.args ?? prev.args,
    startedAt: prev.startedAt ?? next.startedAt,
  };
  return tools.map((t, j) => (j === i ? merged : t));
}

/** Pure turn reducer over server events. */
export function applyEvent(turn: AgentTurn, ev: UiEvent): AgentTurn {
  const startedAt = turn.startedAt ?? ev.at;
  const base: AgentTurn = { ...turn, startedAt };

  switch (ev.type) {
    case 'run_started':
      return base;
    case 'reasoning_delta':
      return {
        ...base,
        reasoning: {
          text: base.reasoning.text + ev.delta,
          live: true,
          startedAt: base.reasoning.startedAt ?? ev.at,
        },
      };
    case 'reasoning_done':
      return { ...base, reasoning: { ...base.reasoning, live: false, endedAt: ev.at } };
    case 'tool_started':
      return {
        ...base,
        tools: upsertTool(base.tools, {
          id: ev.id,
          kind: ev.kind,
          name: ev.name,
          server: str(ev.server),
          args: ev.args,
          status: 'running',
          startedAt: ev.at,
        }),
      };
    case 'tool_completed': {
      const existing = base.tools.find((t) => t.id === ev.id);
      const done: ToolRecord = {
        // A completion can arrive without a start (e.g. mcp_call.failed); still show it.
        ...(existing ?? { id: ev.id, kind: 'other', name: ev.id, startedAt: ev.at }),
        status: ev.status,
        output: ev.output ?? existing?.output,
        error: str(ev.error),
        endedAt: ev.at,
      };
      return {
        ...base,
        tools: existing
          ? base.tools.map((t) => (t.id === ev.id ? done : t))
          : [...base.tools, done],
      };
    }
    case 'approval_required':
      if (base.approvals.some((a) => a.id === ev.id)) return base;
      return {
        ...base,
        status: 'awaiting_approval',
        approvals: [
          ...base.approvals,
          { id: ev.id, name: ev.name, server: str(ev.server), args: ev.args, state: 'pending' },
        ],
      };
    case 'consent_required':
      return { ...base, consents: [...base.consents, { url: ev.url, server: str(ev.server) }] };
    case 'text_delta':
      return {
        ...base,
        status: base.status === 'awaiting_approval' ? 'streaming' : base.status,
        text: base.text + ev.delta,
        textStartedAt: base.textStartedAt ?? ev.at,
        // Answer text means any reasoning stream is over.
        reasoning: base.reasoning.live
          ? { ...base.reasoning, live: false, endedAt: ev.at }
          : base.reasoning,
      };
    case 'citation': {
      const c: CitationRecord = { title: str(ev.title), url: str(ev.url), fileId: str(ev.fileId) };
      const dup = base.citations.some((x) =>
        c.url ? x.url === c.url : c.fileId ? x.fileId === c.fileId : false,
      );
      return dup ? base : { ...base, citations: [...base.citations, c] };
    }
    case 'usage': {
      // One usage event per upstream round (function loop); sum them.
      const u = base.usage;
      return {
        ...base,
        usage: {
          input: (u?.input ?? 0) + ev.input,
          output: (u?.output ?? 0) + ev.output,
          reasoning: (u?.reasoning ?? 0) + (ev.reasoning ?? 0) || undefined,
        },
      };
    }
    case 'error':
      return { ...base, error: { message: ev.message, retryable: ev.retryable } };
    case 'done': {
      // Any terminal status but completed (failed, cancelled, incomplete) can't finish a running tool.
      const closed = ev.status !== 'completed';
      return {
        ...base,
        status: ev.status,
        endedAt: ev.at,
        reasoning: base.reasoning.live
          ? { ...base.reasoning, live: false, endedAt: ev.at }
          : base.reasoning,
        // A run that ended while a tool was still "running" can no longer finish it.
        tools: closed
          ? base.tools.map((t) => (t.status === 'running' ? { ...t, status: 'cancelled' as const } : t))
          : base.tools,
        error:
          ev.status === 'failed' && !base.error
            ? { message: ev.reason ?? 'The agent run failed.', retryable: true }
            : base.error,
      };
    }
  }
}
