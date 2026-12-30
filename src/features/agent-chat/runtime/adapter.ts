import {
  ApiError,
  api,
  type AgentInfo,
  type ConversationSummary,
  type ModelsResponse,
  type RawItem,
  type UploadedFile,
} from './api.ts';
import type { UiEvent } from './events.ts';
import { mapItems } from './mapItems.ts';
import { subscribeRun } from './transport.ts';
import type { AttachedFile, Turn } from '../types.ts';

/** Returned instead of throwing when the backend says the approval was already decided (409). */
export interface ApprovalOutcome {
  alreadyResolved: true;
  approved: boolean;
}

export interface RunHandlers {
  onEvent: (e: UiEvent) => void;
  onEnd: () => void;
  onError: (err: Error) => void;
}

/** Everything the UI needs from a backend. Tests inject a fake; production uses createHttpRuntime(). */
export interface AgentRuntime {
  getAgent(): Promise<AgentInfo>;
  listModels?: () => Promise<ModelsResponse | null>;
  listConversations(): Promise<ConversationSummary[]>;
  createConversation(title?: string, options?: { model?: string; vaultTools?: boolean }): Promise<string>;
  loadThread(conversationId: string): Promise<Turn[]>;
  activeRun(conversationId: string): Promise<{ id: string } | null>;
  startTurn(conversationId: string, text: string, files: AttachedFile[]): Promise<{ runId: string }>;
  /** Stream a run's events from `afterSeq` (replays the log, so reload/reconnect lose nothing). */
  events(runId: string, afterSeq: number, handlers: RunHandlers): { close: () => void };
  cancel(runId: string): Promise<void>;
  approve(runId: string, approvalId: string, approve: boolean): Promise<ApprovalOutcome | void>;
  uploadFile(file: File): Promise<UploadedFile>;
}

export function createHttpRuntime(): AgentRuntime {
  return {
    getAgent: () => api.getAgent(),
    listModels: async () => {
      try {
        return await api.listModels();
      } catch (e) {
        // Older Foundry-only backends don't expose /api/models; fall back cleanly.
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    listConversations: async () => {
      // Follow the backend's cursor so history isn't silently truncated to the first page.
      // The page cap guards against a backend that keeps returning the same cursor.
      const all: ConversationSummary[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 50; page++) {
        const res = await api.listConversations(cursor);
        all.push(...res.items);
        if (!res.hasMore || !res.next || res.next === cursor) break;
        cursor = res.next;
      }
      return all;
    },
    createConversation: async (title, options) => (await api.createConversation(title, options)).id,
    loadThread: async (id) => {
      // Same paging rules as listConversations: without them only the oldest page would load.
      const all: RawItem[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 50; page++) {
        const res = await api.listItems(id, cursor);
        all.push(...res.items);
        if (!res.hasMore || !res.next || res.next === cursor) break;
        cursor = res.next;
      }
      return mapItems(all);
    },
    activeRun: async (id) => (await api.activeRun(id)).run,
    startTurn: (id, text, files) => api.startTurn(id, text, files),
    events: (runId, afterSeq, h) =>
      subscribeRun({ runId, afterSeq, onEvent: h.onEvent, onEnd: h.onEnd, onError: h.onError }),
    cancel: async (runId) => void (await api.cancelRun(runId)),
    approve: async (runId, id, ok) => {
      try {
        await api.approve(runId, id, ok);
      } catch (e) {
        // 409 + {approved}: decided elsewhere (Discord, another tab). That is a state, not a failure.
        // Today's backend answers 404 here, which stays an error.
        const approved = e instanceof ApiError && e.status === 409 ? e.body?.approved : undefined;
        if (typeof approved === 'boolean') return { alreadyResolved: true, approved };
        throw e;
      }
    },
    uploadFile: (file) => api.uploadFile(file),
  };
}
