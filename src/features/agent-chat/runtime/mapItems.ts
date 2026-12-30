import type { RawItem } from './api.ts';
import type { AgentTurn, AttachedFile, CitationRecord, RoundUsage, ToolRecord, Turn } from '../types.ts';
import { newAgentTurn } from '../state/reducer.ts';

type Obj = Record<string, unknown>;
const asObj = (v: unknown): Obj => (typeof v === 'object' && v !== null ? (v as Obj) : {});
const asStr = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const asNum = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

function roundUsage(v: unknown): RoundUsage | undefined {
  const u = asObj(v);
  const input = asNum(u.input);
  const output = asNum(u.output);
  if (input == null || output == null) return undefined;
  return {
    input,
    output,
    reasoning: asNum(u.reasoning),
    genMs: asNum(u.genMs),
    promptMs: asNum(u.promptMs),
    ttftMs: asNum(u.ttftMs),
    cached: asNum(u.cached),
  };
}

/** A local tool that failed stores `{"error": …}` and nothing else as its output. */
function toolError(output: unknown): string | undefined {
  let v = output;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return undefined;
    }
  }
  const o = asObj(v);
  const keys = Object.keys(o);
  if (Array.isArray(v) || keys.length !== 1 || keys[0] !== 'error') return undefined;
  return typeof o.error === 'string' ? o.error : JSON.stringify(o.error);
}

/** Fold one stored `round_stats` item into the turn it describes. */
function addRound(t: AgentTurn, it: Obj): void {
  const usage = roundUsage(it.usage);
  const startedAt = asNum(it.started_at);
  const endedAt = asNum(it.ended_at);
  t.rounds.push({ usage, finishReason: asStr(it.finish_reason), startedAt, endedAt });
  if (startedAt != null && endedAt != null && endedAt >= startedAt) {
    t.recordedSecs = (t.recordedSecs ?? 0) + (endedAt - startedAt);
  }
  if (usage) {
    t.usage = {
      input: (t.usage?.input ?? 0) + usage.input,
      output: (t.usage?.output ?? 0) + usage.output,
      reasoning: (t.usage?.reasoning ?? 0) + (usage.reasoning ?? 0) || undefined,
    };
  }
}

function clock(ts: unknown): string {
  if (typeof ts !== 'number') return '';
  const d = new Date(ts * 1000);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Conversation items -> Turn[]. A user message opens a user turn; everything until the
 * next user message (tool calls, reasoning, assistant messages) folds into one agent turn.
 * Unknown `*_call` items are shown generically, mirroring the backend's normalizer.
 */
export function mapItems(items: RawItem[]): Turn[] {
  const turns: Turn[] = [];
  let agent: AgentTurn | null = null;

  // Function calls that needed approval, by call_id order of their requests. Live, the card
  // appears first and the tool only once it runs, so the tool block moves behind the round's cards.
  let gated: string[] = [];
  const placeGated = () => {
    if (agent) for (const id of gated) agent.blocks.push({ type: 'tool', id });
    gated = [];
  };

  const agentTurn = (it: Obj): AgentTurn => {
    if (!agent) {
      agent = { ...newAgentTurn(`a_${asStr(it.id) ?? turns.length}`, clock(it.created_at)), status: 'completed' };
      turns.push(agent);
    }
    return agent;
  };

  for (const raw of items) {
    const it = asObj(raw);
    const type = asStr(it.type) ?? '';

    if (type !== 'mcp_approval_request') placeGated();

    if (type === 'message' && it.role === 'user') {
      agent = null;
      const parts = Array.isArray(it.content) ? it.content.map(asObj) : [];
      const files: AttachedFile[] = parts
        .filter((p) => p.type === 'input_file' && asStr(p.file_id))
        .map((p) => ({ id: String(p.file_id), filename: asStr(p.filename) ?? String(p.file_id) }));
      turns.push({
        id: `u_${asStr(it.id) ?? turns.length}`,
        role: 'user',
        time: clock(it.created_at),
        text: parts
          .filter((p) => p.type === 'input_text')
          .map((p) => asStr(p.text) ?? '')
          .join('\n'),
        files,
        context: files.map((f) => ({ kind: 'file' as const, label: f.filename })),
      });
      continue;
    }

    if (type === 'message') {
      const t = agentTurn(it);
      const parts = Array.isArray(it.content) ? it.content.map(asObj) : [];
      const text = parts.map((p) => asStr(p.text) ?? '').join('');
      if (text) {
        t.text = t.text ? `${t.text}\n\n${text}` : text;
        t.blocks.push({ type: 'text', itemId: asStr(it.id), text });
      }
      for (const p of parts) {
        for (const a of Array.isArray(p.annotations) ? p.annotations.map(asObj) : []) {
          const c: CitationRecord | null =
            a.type === 'url_citation'
              ? { title: asStr(a.title), url: asStr(a.url) }
              : a.type === 'file_citation'
                ? { title: asStr(a.filename), fileId: asStr(a.file_id) }
                : null;
          if (c && !t.citations.some((x) => (c.url ? x.url === c.url : x.fileId === c.fileId))) {
            t.citations.push(c);
          }
        }
      }
      continue;
    }

    if (type === 'reasoning') {
      const t = agentTurn(it);
      const summary = Array.isArray(it.summary) ? it.summary.map((s) => asStr(asObj(s).text) ?? '') : [];
      const segment = summary.filter(Boolean).join('\n\n');
      if (segment) {
        t.reasoning = { ...t.reasoning, text: [t.reasoning.text, segment].filter(Boolean).join('\n\n') };
        const last = t.blocks[t.blocks.length - 1];
        // Adjacent reasoning items read as one segment, as they do live.
        if (last?.type === 'reasoning') last.text = `${last.text}\n\n${segment}`;
        else t.blocks.push({ type: 'reasoning', text: segment, live: false });
      }
      continue;
    }

    if (type === 'mcp_approval_request') {
      const t = agentTurn(it);
      const id = asStr(it.id) ?? '';
      // call_id is private to the backend: used only to pair the card with its function_call.
      const callId = asStr(it.call_id);
      const tool = callId ? t.tools.find((x) => x.id === callId) : undefined;
      if (tool) {
        // Match the live event, which reports an approved call as an MCP tool of that server.
        tool.kind = 'mcp';
        tool.server = asStr(it.server_label);
        t.blocks = t.blocks.filter((b) => !(b.type === 'tool' && b.id === tool.id));
        gated.push(tool.id);
      }
      t.blocks.push({ type: 'approval', id });
      t.approvals.push({
        id,
        name: asStr(it.name) ?? '',
        server: asStr(it.server_label),
        args: it.arguments,
        // Resolved by a later mcp_approval_response item when the history has one; otherwise
        // the decision isn't recorded and we say so rather than claim it was approved.
        state: 'unknown',
      });
      continue;
    }

    if (type === 'round_stats') {
      addRound(agentTurn(it), it);
      continue;
    }

    if (type === 'mcp_approval_response') {
      const reqId = asStr(it.approval_request_id);
      for (const t of turns) {
        if (t.role !== 'agent') continue;
        const a = t.approvals.find((x) => x.id === reqId);
        if (a) a.state = it.approve === true ? 'approved' : 'denied';
      }
      continue;
    }

    if (type === 'function_call_output' || type.endsWith('_call_output')) {
      const t = agentTurn(it);
      const id = asStr(it.call_id);
      const tool = t.tools.find((x) => x.id === id);
      if (!tool) continue;
      const error = type === 'function_call_output' ? toolError(it.output) : undefined;
      if (error != null) {
        tool.status = 'failed';
        tool.error = error;
      } else {
        tool.output = it.output;
        if (tool.status === 'cancelled') tool.status = 'done';
      }
      continue;
    }

    if (type.endsWith('_call') && type !== 'mcp_list_tools') {
      const t = agentTurn(it);
      const failed = Boolean(it.error) || it.status === 'failed';
      const tool: ToolRecord = {
        id: asStr(it.call_id) ?? asStr(it.id) ?? `${type}_${t.tools.length}`,
        kind: type === 'mcp_call' ? 'mcp' : type === 'openapi_call' ? 'openapi' : type === 'function_call' ? 'function' : 'other',
        name: asStr(it.name) ?? type,
        server: asStr(it.server_label),
        args: it.arguments,
        output: it.output,
        error: it.error ? String(it.error) : undefined,
        // A function call is only done once its output turns up (see above); other kinds carry
        // their result on the item itself.
        status: failed
          ? 'failed'
          : type === 'function_call' && it.output === undefined
            ? 'cancelled'
            : 'done',
      };
      t.tools.push(tool);
      t.blocks.push({ type: 'tool', id: tool.id });
    }
  }
  placeGated();
  for (const t of turns) {
    // A turn whose last round ran out of tokens did not complete.
    if (t.role === 'agent' && t.rounds[t.rounds.length - 1]?.finishReason === 'length') {
      t.status = 'incomplete';
      t.stopReason = 'max_output_tokens';
    }
  }
  return turns;
}
