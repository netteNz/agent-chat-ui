/**
 * UiEvent contract, mirrored by hand from api/app/events.py (the source of truth).
 * api/tests/fixtures/ui_events.json is parsed by both sides in tests to catch drift.
 */
export type ToolKind = 'mcp' | 'openapi' | 'function' | 'other';
export type DoneStatus = 'completed' | 'incomplete' | 'failed' | 'cancelled';

interface Base {
  /** Monotonic per-run sequence (1-based); used for resume and de-duplication. */
  seq: number;
  /** Server wall-clock seconds. */
  at: number;
}

export type UiEvent = Base &
  (
    | { type: 'run_started'; responseId: string; conversationId: string }
    | { type: 'reasoning_delta'; delta: string }
    | { type: 'reasoning_done' }
    | {
        type: 'tool_started';
        id: string;
        kind: ToolKind;
        name: string;
        server?: string | null;
        args?: unknown;
      }
    | {
        type: 'tool_completed';
        id: string;
        status: 'done' | 'failed';
        output?: unknown;
        error?: string | null;
      }
    | {
        type: 'approval_required';
        id: string;
        name: string;
        server?: string | null;
        args?: unknown;
      }
    | { type: 'consent_required'; url: string; server?: string | null }
    | { type: 'text_delta'; itemId: string; delta: string }
    | { type: 'citation'; title?: string | null; url?: string | null; fileId?: string | null }
    | { type: 'usage'; input: number; output: number; reasoning?: number | null }
    | { type: 'done'; status: DoneStatus; reason?: string | null }
    | { type: 'error'; message: string; retryable: boolean }
  );

export type UiEventType = UiEvent['type'];

const REQUIRED: Record<UiEventType, [string, 'string' | 'number' | 'boolean'][]> = {
  run_started: [['responseId', 'string'], ['conversationId', 'string']],
  reasoning_delta: [['delta', 'string']],
  reasoning_done: [],
  tool_started: [['id', 'string'], ['kind', 'string'], ['name', 'string']],
  tool_completed: [['id', 'string'], ['status', 'string']],
  approval_required: [['id', 'string'], ['name', 'string']],
  consent_required: [['url', 'string']],
  text_delta: [['itemId', 'string'], ['delta', 'string']],
  citation: [],
  usage: [['input', 'number'], ['output', 'number']],
  done: [['status', 'string']],
  error: [['message', 'string'], ['retryable', 'boolean']],
};

/** Runtime guard for events arriving over the wire; unknown/malformed events return null. */
export function parseUiEvent(raw: unknown): UiEvent | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.seq !== 'number' || typeof o.at !== 'number') return null;
  const spec = typeof o.type === 'string' ? REQUIRED[o.type as UiEventType] : undefined;
  if (!spec) return null;
  for (const [key, t] of spec) if (typeof o[key] !== t) return null;
  return raw as UiEvent;
}
