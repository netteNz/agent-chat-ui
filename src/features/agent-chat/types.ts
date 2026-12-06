import type { ContextRef } from '../../components/chat/UserMessage.tsx';
import type { ToolCall } from '../../components/chat/ToolCallGroup.tsx';
import type { Column } from '../../components/data/DataTable.tsx';

export type LayoutMode = 'chat-first' | 'artifact-first' | 'focus';
export type InspectorTab = 'artifact' | 'trace' | 'files';
export type ArtifactView = 'dash' | 'report' | 'table';

export interface RichTextPart {
  text: string;
  bold?: boolean;
}

export type AnswerBlock =
  | { type: 'p'; parts: RichTextPart[] }
  | { type: 'h'; text: string }
  | { type: 'ul'; items: RichTextPart[][] }
  | {
      type: 'table';
      columns: Column[];
      rows: Record<string, string>[];
      totalRow?: boolean;
    }
  | {
      type: 'artifact';
      target: ArtifactView;
      title: string;
      kind: string;
      meta: string;
    };

export interface UserTurn {
  id: string;
  role: 'user';
  time: string;
  text: string;
  context: ContextRef[];
}

export interface AgentTurn {
  id: string;
  role: 'agent';
  time: string;
  done?: boolean;
  streaming?: boolean;
  stopped?: boolean;
  meta?: string;
  thinking: {
    live: boolean;
    duration?: string;
    text: string;
  };
  tools: ToolCall[];
  blocks: AnswerBlock[];
  followups?: string[];
}

export type Turn = UserTurn | AgentTurn;

export interface ConversationItemData {
  id: string;
  title: string;
  meta: string;
}

export interface ConversationSection {
  section: string;
  items: ConversationItemData[];
}

export interface QueueItem {
  id: string;
  text: string;
  context: ContextRef[];
}

export interface TraceSpanData {
  id: string;
  name: string;
  kind: 'tool' | 'model';
  target: string;
  start: number;
  duration: number;
  input: string;
  output: string;
}

export interface SourceItem {
  kind: ContextRef['kind'];
  label: string;
  desc: string;
}

export interface SlashCommandItem {
  name: string;
  desc: string;
  icon: string;
}

export interface SchemaGroup {
  id: string;
  tables: { name: string; rows: string }[];
}

export interface StarterCardData {
  icon: string;
  title: string;
  prompt: string;
}
