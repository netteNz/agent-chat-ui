import type { RawItem } from './api.ts';
import type { AgentTurn, AttachedFile, CitationRecord, ToolRecord, Turn } from '../types.ts';
import { newAgentTurn } from '../state/reducer.ts';

type Obj = Record<string, unknown>;
const asObj = (v: unknown): Obj => (typeof v === 'object' && v !== null ? (v as Obj) : {});
const asStr = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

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
      if (tool) tool.output = it.output;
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
        status: failed ? 'failed' : 'done',
      };
      t.tools.push(tool);
      t.blocks.push({ type: 'tool', id: tool.id });
    }
  }
  placeGated();
  return turns;
}
