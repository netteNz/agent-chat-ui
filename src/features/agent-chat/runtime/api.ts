/**
 * Browser talks to this base: '/api' (Vite proxy locally, SWA linked backend) or a direct
 * backend host. Every backend route lives under /api, so a bare host such as
 * `https://backend.example.com` gets `/api` appended; a base that already ends in /api is kept.
 */
export const API_BASE: string = normalizeBase(import.meta.env.VITE_API_BASE_URL);

export function normalizeBase(configured: string | undefined): string {
  if (!configured) return '/api';
  const trimmed = configured.replace(/\/+$/, '');
  return /\/api$/.test(trimmed) ? trimmed : `${trimmed}/api`;
}

export class ApiError extends Error {
  readonly status: number;
  /** Parsed JSON error body, when there was one (the 409 on approvals carries `approved`). */
  readonly body: Record<string, unknown> | undefined;
  constructor(status: number, message: string, body?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export interface AgentInfo {
  name: string;
  version?: string | null;
  description?: string | null;
  model?: string | null;
  tools: { type: string; label: string }[];
}

export type ModelCategory =
  | 'cloud'
  | 'coding'
  | 'cybersec'
  | 'guardrail'
  | 'reasoning'
  | 'abliterated'
  | 'local';

export interface ModelOption {
  id: string;
  label: string;
  backend: 'foundry' | 'local';
  category: ModelCategory;
  supportsFiles: boolean;
  supportsVault: boolean;
  defaultVault: boolean;
}

export interface ModelsResponse {
  defaultModel: string;
  models: ModelOption[];
}

export interface ConversationSummary {
  id: string;
  title: string;
  createdAt?: number | null;
  model?: string;
  backend?: 'foundry' | 'local';
  vaultTools?: boolean;
}

export interface UploadedFile {
  id: string;
  filename: string;
  bytes?: number;
}

/** Raw conversation item as returned by Foundry (shape mapped in mapItems.ts). */
export type RawItem = Record<string, unknown>;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  // CSRF guard: the backend rejects non-GET requests without this custom header, which also
  // forces a CORS preflight (multipart uploads would otherwise be a "simple" request).
  const method = (init?.method ?? 'GET').toUpperCase();
  const headers = new Headers(init?.headers);
  if (method !== 'GET' && method !== 'HEAD') headers.set('X-Agent-Client', 'web');
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    // Backend errors are always {message}; fall back to status text for proxies.
    let message = res.statusText || `HTTP ${res.status}`;
    let parsed: Record<string, unknown> | undefined;
    try {
      const body: unknown = await res.json();
      if (typeof body === 'object' && body !== null && !Array.isArray(body)) {
        parsed = body as Record<string, unknown>;
        if (typeof parsed.message === 'string' && parsed.message) message = parsed.message;
      }
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, message, parsed);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const api = {
  getAgent: () => request<AgentInfo>('/agent'),
  listModels: () => request<ModelsResponse>('/models'),
  listConversations: (cursor?: string) =>
    request<{ items: ConversationSummary[]; hasMore: boolean; next: string | null }>(
      `/conversations${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
    ),
  createConversation: (title?: string, options?: { model?: string; vaultTools?: boolean }) =>
    request<{ id: string; model?: string; backend?: 'foundry' | 'local'; vaultTools?: boolean }>(
      '/conversations',
      json('POST', {
        title,
        ...(options?.model ? { model: options.model } : {}),
        ...(options?.vaultTools !== undefined ? { vaultTools: options.vaultTools } : {}),
      }),
    ),
  listItems: (conversationId: string, after?: string) =>
    request<{ items: RawItem[]; hasMore: boolean; next?: string | null }>(
      `/conversations/${conversationId}/items${after ? `?after=${encodeURIComponent(after)}` : ''}`,
    ),
  activeRun: (conversationId: string) =>
    request<{ run: { id: string; status: string } | null }>(
      `/conversations/${conversationId}/active-run`,
    ),
  startTurn: (conversationId: string, text: string, files: UploadedFile[]) =>
    request<{ runId: string }>(
      `/conversations/${conversationId}/turns`,
      json('POST', { text, files: files.map((f) => ({ id: f.id, filename: f.filename })) }),
    ),
  cancelRun: (runId: string) => request<{ status: string }>(`/runs/${runId}/cancel`, { method: 'POST' }),
  approve: (runId: string, approvalRequestId: string, approve: boolean) =>
    request<{ status: string }>(`/runs/${runId}/approvals`, json('POST', { approvalRequestId, approve })),
  uploadFile: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<UploadedFile>('/files', { method: 'POST', body: form });
  },
  pollEvents: (runId: string, after: number, signal?: AbortSignal) =>
    request<{ events: unknown[]; done: boolean }>(`/runs/${runId}/events?after=${after}`, { signal }),
};

export type Api = typeof api;
