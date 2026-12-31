import type { ContextRef } from '../../components/chat/UserMessage.tsx';
import type { ToolKind } from './runtime/events.ts';

/** chat: panel closed. split: panel at its normal width. artifact: panel gets most of the width. */
export type LayoutMode = 'chat' | 'split' | 'artifact';
/** Pre-rename names still accepted from `?layout=` and the `layout` prop. */
export type LegacyLayoutMode = 'chat-first' | 'artifact-first' | 'focus';
export type InspectorTab = 'artifact' | 'trace' | 'files';

export interface AttachedFile {
  id: string;
  filename: string;
}

export interface UserTurn {
  id: string;
  role: 'user';
  time: string;
  text: string;
  files: AttachedFile[];
  context: ContextRef[];
}

export type ToolStatus = 'running' | 'done' | 'failed' | 'cancelled';

export interface ToolRecord {
  id: string;
  kind: ToolKind;
  name: string;
  server?: string;
  args?: unknown;
  output?: unknown;
  error?: string;
  status: ToolStatus;
  /** Server timestamps in seconds (Foundry gives none per item; the backend stamps `at`). */
  startedAt?: number;
  endedAt?: number;
}

export interface ApprovalRecord {
  id: string;
  name: string;
  server?: string;
  args?: unknown;
  /** 'unknown': reloaded from history with no recorded decision. */
  state: 'pending' | 'approved' | 'denied' | 'unknown';
  /**
   * Set only by the server's `approval_resolved` (or a 409 on our own request): the decision is
   * final. An optimistic click leaves it unset so a failed request can still be rolled back.
   */
  resolvedBy?: string;
}

export interface ConsentRecord {
  url: string;
  server?: string;
}

export interface CitationRecord {
  title?: string;
  url?: string;
  fileId?: string;
}

/**
 * One step of an agent turn, in the order it happened. Tools and approvals are referenced by id
 * so their state lives in one place; consents by index into `consents`. Times are server seconds
 * and absent on reloaded turns.
 */
export type TurnBlock =
  | { type: 'reasoning'; text: string; live: boolean; startedAt?: number; endedAt?: number }
  | { type: 'text'; itemId?: string; text: string; startedAt?: number; endedAt?: number }
  | { type: 'tool'; id: string }
  | { type: 'approval'; id: string }
  | { type: 'consent'; index: number };

/** Token figures of one model round. The timing fields come from local backends only. */
export interface RoundUsage {
  input: number;
  output: number;
  reasoning?: number;
  /** Decode time, ms. */
  genMs?: number;
  promptMs?: number;
  /** Time to first token, ms. */
  ttftMs?: number;
  cached?: number;
}

export interface RoundRecord {
  usage?: RoundUsage;
  /** Reloaded rounds only: why the model stopped, and its wall-clock bounds in seconds. */
  finishReason?: string;
  startedAt?: number;
  endedAt?: number;
}

export type TurnStatus =
  | 'streaming'
  | 'awaiting_approval'
  | 'completed'
  | 'incomplete'
  | 'failed'
  | 'cancelled';

export interface AgentTurn {
  id: string;
  role: 'agent';
  time: string;
  status: TurnStatus;
  runId?: string;
  /** Render order. `text`, `reasoning`, `tools` and `approvals` below are the flat views of it. */
  blocks: TurnBlock[];
  reasoning: { text: string; live: boolean; startedAt?: number; endedAt?: number };
  tools: ToolRecord[];
  approvals: ApprovalRecord[];
  consents: ConsentRecord[];
  /** Markdown, accumulated from text deltas. */
  text: string;
  citations: CitationRecord[];
  /** Summed over rounds. Input counts the prompt once per round, so it is not the context size. */
  usage?: { input: number; output: number; reasoning?: number };
  /** One per model round, in order. */
  rounds: RoundRecord[];
  /** Why an incomplete turn stopped, e.g. `max_output_tokens`. */
  stopReason?: string;
  /**
   * Reloaded turns: seconds spent in model rounds, summed. Tool runs and approval waits fall
   * between rounds and are not in it.
   */
  recordedSecs?: number;
  error?: { message: string; retryable: boolean };
  /** First / last event time (server seconds); drives the trace timeline. */
  startedAt?: number;
  endedAt?: number;
  textStartedAt?: number;
}

export type Turn = UserTurn | AgentTurn;

export const isActive = (t: AgentTurn): boolean =>
  t.status === 'streaming' || t.status === 'awaiting_approval';

/**
 * True for a finished turn rebuilt from conversation history (`mapItems`): items carry no event
 * timestamps or run id, so there is no timeline to draw. Local history does keep token figures
 * and round times (`rounds`); Foundry history keeps neither.
 *
 * Invariant: every client-side terminal transition (closeFailed, failTurn, stop) goes through
 * `applyEvent(done)`, which stamps `startedAt`. So a finished turn without one can only be a
 * history turn. `runId` and `error` can't be used instead: a failed live turn also lacks a runId
 * when the POST never returned, and history turns can't carry an error at all.
 */
export const isUntimed = (t: AgentTurn): boolean => !isActive(t) && t.startedAt == null;

export interface QueueItem {
  id: string;
  /** Conversation the message belongs to (null = start a new conversation). */
  convId: string | null;
  text: string;
  files: AttachedFile[];
}

export interface ConversationItemData {
  id: string;
  title: string;
  createdAt?: number | null;
  model?: string;
  backend?: 'foundry' | 'local';
  vaultTools?: boolean;
}

export interface ConversationSection {
  section: string;
  items: ConversationItemData[];
}
