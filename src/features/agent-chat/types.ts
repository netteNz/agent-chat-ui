import type { ContextRef } from '../../components/chat/UserMessage.tsx';
import type { ToolKind } from './runtime/events.ts';

export type LayoutMode = 'chat-first' | 'artifact-first' | 'focus';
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
  reasoning: { text: string; live: boolean; startedAt?: number; endedAt?: number };
  tools: ToolRecord[];
  approvals: ApprovalRecord[];
  consents: ConsentRecord[];
  /** Markdown, accumulated from text deltas. */
  text: string;
  citations: CitationRecord[];
  usage?: { input: number; output: number; reasoning?: number };
  error?: { message: string; retryable: boolean };
  /** First / last event time (server seconds); drives the trace timeline. */
  startedAt?: number;
  endedAt?: number;
  textStartedAt?: number;
}

export type Turn = UserTurn | AgentTurn;

export const isActive = (t: AgentTurn): boolean =>
  t.status === 'streaming' || t.status === 'awaiting_approval';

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
}

export interface ConversationSection {
  section: string;
  items: ConversationItemData[];
}
