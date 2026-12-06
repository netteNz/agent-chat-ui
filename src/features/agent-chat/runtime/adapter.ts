import type { ContextRef } from '../../../components/chat/UserMessage.tsx';
import type { ToolCall } from '../../../components/chat/ToolCallGroup.tsx';
import type { AnswerBlock } from '../types.ts';

/**
 * Discriminated union of incremental turn events emitted by any AgentRuntime.
 * Separating this contract from React state lets an SSE/WebSocket backend replace
 * mockRuntime without modifying UI components.
 */
export type AgentStreamEvent =
  | { type: 'thinking_delta'; text: string }
  | { type: 'thinking_done'; duration: string }
  | { type: 'tool_start'; tool: ToolCall }
  | { type: 'tool_done'; toolId: string; artifactVersion?: number }
  | { type: 'block_start'; block: AnswerBlock }
  | { type: 'block_update'; blockIndex: number; block: AnswerBlock }
  | { type: 'done'; meta: string; followups?: string[] };

export interface RunTurnInput {
  conversationId: string;
  prompt: string;
  context: ContextRef[];
  signal: AbortSignal;
}

export interface AgentRuntime {
  runTurn(input: RunTurnInput): AsyncIterable<AgentStreamEvent>;
}
