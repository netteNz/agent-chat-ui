/**
 * UiEvent contract, mirrored by hand from api/app/events.py (the source of truth).
 * api/tests/fixtures/ui_events.json is parsed by both sides in tests to catch drift.
 */
export type ToolKind = 'mcp' | 'openapi' | 'function' | 'other';
export type DoneStatus = 'completed' | 'incomplete' | 'failed' | 'cancelled';
/**
 * Where an approval was decided. The `string & {}` arm keeps autocomplete for the known values
 * while letting a source added later pass through instead of being rejected.
 */
export type ApprovalSource = 'web' | 'discord' | 'timeout' | (string & {});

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
    | { type: 'approval_resolved'; id: string; approved: boolean; source: ApprovalSource }
    | { type: 'consent_required'; url: string; server?: string | null }
    | { type: 'text_delta'; itemId: string; delta: string }
    | { type: 'citation'; title?: string | null; url?: string | null; fileId?: string | null }
    | {
        type: 'usage';
        input: number;
        output: number;
        reasoning?: number | null;
        // Local backend only. genMs is decode time, not the wall time of the round.
        genMs?: number | null;
        promptMs?: number | null;
        ttftMs?: number | null;
        cached?: number | null;
      }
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
  approval_resolved: [['id', 'string'], ['approved', 'boolean'], ['source', 'string']],
  consent_required: [['url', 'string']],
  text_delta: [['itemId', 'string'], ['delta', 'string']],
  citation: [],
  usage: [['input', 'number'], ['output', 'number']],
  done: [['status', 'string']],
  error: [['message', 'string'], ['retryable', 'boolean']],
};

/**
 * Closed value sets for discriminating fields. The reducer stores these straight into turn and
 * tool state, so an out-of-contract value would put the UI in a state nothing renders.
 */
const ENUMS: Partial<Record<UiEventType, Record<string, readonly string[]>>> = {
  tool_started: { kind: ['mcp', 'openapi', 'function', 'other'] satisfies ToolKind[] },
  tool_completed: { status: ['done', 'failed'] },
  done: { status: ['completed', 'incomplete', 'failed', 'cancelled'] satisfies DoneStatus[] },
};

/** Optional fields: absent or null is fine, but a present value must have the right type. */
const OPTIONAL: Partial<Record<UiEventType, [string, 'string' | 'number'][]>> = {
  tool_started: [['server', 'string']],
  tool_completed: [['error', 'string']],
  approval_required: [['server', 'string']],
  consent_required: [['server', 'string']],
  citation: [['title', 'string'], ['url', 'string'], ['fileId', 'string']],
  usage: [
    ['reasoning', 'number'],
    ['genMs', 'number'],
    ['promptMs', 'number'],
    ['ttftMs', 'number'],
    ['cached', 'number'],
  ],
  done: [['reason', 'string']],
};

/** Runtime guard for events arriving over the wire; unknown/malformed events return null. */
export function parseUiEvent(raw: unknown): UiEvent | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.seq !== 'number' || typeof o.at !== 'number') return null;
  // Own properties only: a wire type such as "constructor" would otherwise find Object.prototype's.
  if (typeof o.type !== 'string' || !Object.hasOwn(REQUIRED, o.type)) return null;
  const type = o.type as UiEventType;
  for (const [key, t] of REQUIRED[type]) if (typeof o[key] !== t) return null;
  for (const [key, allowed] of Object.entries(ENUMS[type] ?? {})) {
    if (!allowed.includes(o[key] as string)) return null;
  }
  for (const [key, t] of OPTIONAL[type] ?? []) {
    if (o[key] != null && typeof o[key] !== t) return null;
  }
  return raw as UiEvent;
}
