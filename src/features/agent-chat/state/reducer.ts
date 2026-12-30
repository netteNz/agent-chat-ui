import type { AgentTurn, CitationRecord, RoundUsage, ToolRecord, TurnBlock } from '../types.ts';
import type { UiEvent } from '../runtime/events.ts';

export function newAgentTurn(id: string, time: string): AgentTurn {
  return {
    id,
    role: 'agent',
    time,
    status: 'streaming',
    blocks: [],
    reasoning: { text: '', live: false },
    tools: [],
    approvals: [],
    consents: [],
    text: '',
    citations: [],
    rounds: [],
  };
}

const str = (v: string | null | undefined): string | undefined => v ?? undefined;
const num = (v: number | null | undefined): number | undefined => v ?? undefined;

/** Whatever comes next, the reasoning stream and the current text segment are over. */
function closeOpen(turn: AgentTurn, at: number): AgentTurn {
  const last = turn.blocks[turn.blocks.length - 1];
  const open =
    last &&
    ((last.type === 'reasoning' && last.live) || (last.type === 'text' && last.endedAt == null));
  if (!open && !turn.reasoning.live) return turn;
  return {
    ...turn,
    blocks: open
      ? [
          ...turn.blocks.slice(0, -1),
          last.type === 'reasoning' ? { ...last, live: false, endedAt: at } : { ...last, endedAt: at },
        ]
      : turn.blocks,
    reasoning: turn.reasoning.live ? { ...turn.reasoning, live: false, endedAt: at } : turn.reasoning,
  };
}

function pushBlock(turn: AgentTurn, block: TurnBlock, at: number): AgentTurn {
  const closed = closeOpen(turn, at);
  return { ...closed, blocks: [...closed.blocks, block] };
}

/** A tool keeps the place where it first appeared, however often it is announced again. */
const placeTool = (turn: AgentTurn, id: string, at: number): AgentTurn =>
  turn.blocks.some((b) => b.type === 'tool' && b.id === id)
    ? turn
    : pushBlock(turn, { type: 'tool', id }, at);

/** Segments read as separate paragraphs in the flat `text` / `reasoning.text`. */
const joinSegment = (all: string, delta: string): string => (all ? `${all}\n\n${delta}` : delta);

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

/**
 * Record a decision on one approval. `source` marks it as server-confirmed (see
 * ApprovalRecord.resolvedBy); omit it for the optimistic local click. The turn leaves
 * awaiting_approval only when no other approval is still pending, and a terminal turn never
 * changes status. Unknown ids are ignored.
 */
export function settleApproval(
  turn: AgentTurn,
  id: string,
  approved: boolean,
  source?: string,
): AgentTurn {
  if (!turn.approvals.some((a) => a.id === id)) return turn;
  const approvals = turn.approvals.map((a) =>
    a.id === id
      ? { ...a, state: approved ? ('approved' as const) : ('denied' as const), resolvedBy: source ?? a.resolvedBy }
      : a,
  );
  const pending = approvals.some((a) => a.state === 'pending');
  return {
    ...turn,
    approvals,
    status: turn.status === 'awaiting_approval' && !pending ? 'streaming' : turn.status,
  };
}

/** Pure turn reducer over server events. */
export function applyEvent(turn: AgentTurn, ev: UiEvent): AgentTurn {
  const startedAt = turn.startedAt ?? ev.at;
  const base: AgentTurn = { ...turn, startedAt };

  switch (ev.type) {
    case 'run_started':
      return base;
    case 'reasoning_delta': {
      // Adjacent reasoning is one segment (Foundry sends several summary parts, each with its own
      // done). Anything in between (tool, approval, text) starts a new one.
      const last = base.blocks[base.blocks.length - 1];
      const same = last?.type === 'reasoning' ? last : undefined;
      const next = same
        ? {
            ...base,
            blocks: [
              ...base.blocks.slice(0, -1),
              { type: 'reasoning' as const, text: same.text + ev.delta, live: true, startedAt: same.startedAt },
            ],
          }
        : pushBlock(base, { type: 'reasoning', text: ev.delta, live: true, startedAt: ev.at }, ev.at);
      return {
        ...next,
        reasoning: {
          text: same ? base.reasoning.text + ev.delta : joinSegment(base.reasoning.text, ev.delta),
          live: true,
          startedAt: base.reasoning.startedAt ?? ev.at,
        },
      };
    }
    case 'reasoning_done':
      return base.reasoning.live ? closeOpen(base, ev.at) : base;
    case 'tool_started': {
      const placed = placeTool(base, ev.id, ev.at);
      return {
        ...placed,
        tools: upsertTool(placed.tools, {
          id: ev.id,
          kind: ev.kind,
          name: ev.name,
          server: str(ev.server),
          args: ev.args,
          status: 'running',
          startedAt: ev.at,
        }),
      };
    }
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
      const placed = placeTool(base, ev.id, ev.at);
      return {
        ...placed,
        tools: existing
          ? placed.tools.map((t) => (t.id === ev.id ? done : t))
          : [...placed.tools, done],
      };
    }
    case 'approval_required':
      if (base.approvals.some((a) => a.id === ev.id)) return base;
      return {
        ...pushBlock(base, { type: 'approval', id: ev.id }, ev.at),
        status: 'awaiting_approval',
        approvals: [
          ...base.approvals,
          { id: ev.id, name: ev.name, server: str(ev.server), args: ev.args, state: 'pending' },
        ],
      };
    case 'approval_resolved':
      return settleApproval(base, ev.id, ev.approved, ev.source);
    case 'consent_required':
      return {
        ...pushBlock(base, { type: 'consent', index: base.consents.length }, ev.at),
        consents: [...base.consents, { url: ev.url, server: str(ev.server) }],
      };
    case 'text_delta': {
      const status = base.status === 'awaiting_approval' ? ('streaming' as const) : base.status;
      // Answer text means any reasoning stream is over.
      const last = base.blocks[base.blocks.length - 1];
      const same = last?.type === 'text' && last.itemId === ev.itemId ? last : undefined;
      const next = same
        ? {
            ...base,
            blocks: [...base.blocks.slice(0, -1), { ...same, text: same.text + ev.delta, endedAt: undefined }],
          }
        : pushBlock(base, { type: 'text', itemId: ev.itemId, text: ev.delta, startedAt: ev.at }, ev.at);
      return {
        ...next,
        status,
        text: same ? base.text + ev.delta : joinSegment(base.text, ev.delta),
        textStartedAt: base.textStartedAt ?? ev.at,
      };
    }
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
      const round: RoundUsage = {
        input: ev.input,
        output: ev.output,
        reasoning: num(ev.reasoning),
        genMs: num(ev.genMs),
        promptMs: num(ev.promptMs),
        ttftMs: num(ev.ttftMs),
        cached: num(ev.cached),
      };
      return {
        ...base,
        rounds: [...base.rounds, { usage: round }],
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
        ...closeOpen(base, ev.at),
        status: ev.status,
        endedAt: ev.at,
        stopReason: ev.status === 'incomplete' ? str(ev.reason) : undefined,
        // Nothing can answer an approval once the run is over: drop the buttons.
        approvals: base.approvals.map((a) =>
          a.state === 'pending' ? { ...a, state: 'unknown' as const } : a,
        ),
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
    default:
      // A type this client doesn't know (newer backend): leave the turn exactly as it was.
      return turn;
  }
}
