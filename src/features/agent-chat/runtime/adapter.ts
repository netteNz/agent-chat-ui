import { api, type AgentInfo, type ConversationSummary, type UploadedFile } from './api.ts';
import type { UiEvent } from './events.ts';
import { mapItems } from './mapItems.ts';
import { subscribeRun } from './transport.ts';
import type { AttachedFile, Turn } from '../types.ts';

export interface RunHandlers {
  onEvent: (e: UiEvent) => void;
  onEnd: () => void;
  onError: (err: Error) => void;
}

/** Everything the UI needs from a backend. Tests inject a fake; production uses createHttpRuntime(). */
export interface AgentRuntime {
  getAgent(): Promise<AgentInfo>;
  listConversations(): Promise<ConversationSummary[]>;
  createConversation(title?: string): Promise<string>;
  loadThread(conversationId: string): Promise<Turn[]>;
  activeRun(conversationId: string): Promise<{ id: string } | null>;
  startTurn(conversationId: string, text: string, files: AttachedFile[]): Promise<{ runId: string }>;
  /** Stream a run's events from `afterSeq` (replays the log, so reload/reconnect lose nothing). */
  events(runId: string, afterSeq: number, handlers: RunHandlers): { close: () => void };
  cancel(runId: string): Promise<void>;
  approve(runId: string, approvalId: string, approve: boolean): Promise<void>;
  uploadFile(file: File): Promise<UploadedFile>;
}

export function createHttpRuntime(): AgentRuntime {
  return {
    getAgent: () => api.getAgent(),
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
    createConversation: async (title) => (await api.createConversation(title)).id,
    loadThread: async (id) => mapItems((await api.listItems(id)).items),
    activeRun: async (id) => (await api.activeRun(id)).run,
    startTurn: (id, text, files) => api.startTurn(id, text, files),
    events: (runId, afterSeq, h) =>
      subscribeRun({ runId, afterSeq, onEvent: h.onEvent, onEnd: h.onEnd, onError: h.onError }),
    cancel: async (runId) => void (await api.cancelRun(runId)),
    approve: async (runId, id, ok) => void (await api.approve(runId, id, ok)),
    uploadFile: (file) => api.uploadFile(file),
  };
}
