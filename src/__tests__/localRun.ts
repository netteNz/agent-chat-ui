/** One local multi-round run, as live events and as the items the backend stores for it. */
import { applyEvent, newAgentTurn } from '../features/agent-chat/state/reducer.ts';
import type { AgentTurn, Turn } from '../features/agent-chat/types.ts';
import type { UiEvent } from '../features/agent-chat/runtime/events.ts';
import type { RawItem } from '../features/agent-chat/runtime/api.ts';
import type { DraftEvent } from './fakeRuntime.ts';

export const fold = (events: DraftEvent[]): AgentTurn =>
  events.reduce<AgentTurn>(
    (t, e, i) => applyEvent(t, { ...e, seq: i + 1, at: 100 + i } as UiEvent),
    newAgentTurn('a1', '10:00'),
  );

export function agentOf(turns: Turn[]): AgentTurn {
  const t = turns.find((x) => x.role === 'agent');
  if (t?.role !== 'agent') throw new Error('expected an agent turn');
  return t;
}

const ARGS = JSON.stringify({ command: 'python -m pytest', changed_files: ['pricing.py'] });
const call = (id: string, name: string): DraftEvent[] => [
  { type: 'tool_started', id, kind: 'function', name, args: '{}' },
  { type: 'tool_completed', id, status: 'done', output: 'ok' },
];

export const localRunEvents = (): DraftEvent[] => [
  { type: 'reasoning_delta', delta: 'Look at the file.' },
  { type: 'reasoning_done' },
  ...call('call_read', 'read_file'),
  { type: 'reasoning_delta', delta: 'Patch it.' },
  { type: 'reasoning_done' },
  ...call('call_patch', 'patch_file'),
  { type: 'approval_required', id: 'apr_1', name: 'run_tests', server: 'workspace', args: ARGS },
  { type: 'approval_resolved', id: 'apr_1', approved: true, source: 'web' },
  { type: 'tool_started', id: 'call_test', kind: 'mcp', name: 'run_tests', server: 'workspace', args: ARGS },
  { type: 'tool_completed', id: 'call_test', status: 'done', output: '{"ok": true}' },
  { type: 'text_delta', itemId: 'msg_1', delta: 'Fixed.' },
];

const reasoning = (id: string, text: string): RawItem => ({ id, type: 'reasoning', summary: [{ text }] });
const fn = (id: string, name: string): RawItem => ({
  id: `fc_${id}`, type: 'function_call', call_id: id, name, arguments: '{}',
});
const out = (id: string, output: string): RawItem => ({
  id: `o_${id}`, type: 'function_call_output', call_id: id, output,
});

export const localRunItems = (): RawItem[] => [
  { id: 'u1', type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Fix it' }] },
  reasoning('rs1', 'Look at the file.'),
  fn('call_read', 'read_file'),
  out('call_read', 'ok'),
  reasoning('rs2', 'Patch it.'),
  fn('call_patch', 'patch_file'),
  out('call_patch', 'ok'),
  fn('call_test', 'run_tests'),
  {
    id: 'apr_1', type: 'mcp_approval_request', name: 'run_tests', server_label: 'workspace',
    arguments: ARGS, call_id: 'call_test', workspace_digest: 'digest_secret',
  },
  { id: 'ar1', type: 'mcp_approval_response', approval_request_id: 'apr_1', approve: true },
  out('call_test', '{"ok": true}'),
  { id: 'msg_1', type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Fixed.' }] },
];
