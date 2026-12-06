import { API_BASE, api } from './api.ts';
import { parseUiEvent, type UiEvent, type UiEventType } from './events.ts';

/**
 * Run event transport: EventSource first, JSON polling as fallback.
 *
 * Liveness: browsers never surface SSE comments, so the server sends a *named*
 * `heartbeat` event every ~10 s (plus a `: ping` comment for proxies). We listen for it
 * and treat >stallMs without any event/heartbeat as a failed window.
 *
 * Failure accounting: the server deliberately closes each window (~40 s), which fires
 * `error` on the EventSource but is NOT a failure if the connection had opened since the
 * previous error. Only errors with no intervening `open` (refused, 503, stalled) count;
 * `maxSseFailures` of those in a row switch to polling for the rest of the run.
 */

const EVENT_TYPES: UiEventType[] = [
  'run_started', 'reasoning_delta', 'reasoning_done', 'tool_started', 'tool_completed',
  'approval_required', 'consent_required', 'text_delta', 'citation', 'usage', 'done', 'error',
];

export interface EventSourceLike {
  readyState: number;
  onopen: ((ev: Event) => void) | null;
  onerror: ((ev: Event) => void) | null;
  addEventListener(type: string, listener: (ev: MessageEvent<string>) => void): void;
  close(): void;
}
export type EventSourceCtor = new (url: string) => EventSourceLike;

export interface PollResult {
  events: UiEvent[];
  done: boolean;
}

export interface SubscribeOptions {
  runId: string;
  afterSeq?: number;
  onEvent: (e: UiEvent) => void;
  /** Called once the `done` event was delivered. */
  onEnd?: () => void;
  /** Unrecoverable: run expired (404) or repeated polling failures. */
  onError?: (err: Error) => void;
  baseUrl?: string;
  eventSource?: EventSourceCtor;
  poll?: (runId: string, after: number, signal: AbortSignal) => Promise<PollResult>;
  stallMs?: number;
  maxSseFailures?: number;
  reopenDelayMs?: number;
  pollMinMs?: number;
  pollMaxMs?: number;
}

export interface Subscription {
  close: () => void;
  readonly mode: () => 'sse' | 'polling' | 'closed';
}

const CLOSED = 2; // EventSource.CLOSED

export function subscribeRun(opts: SubscribeOptions): Subscription {
  const {
    runId,
    baseUrl = API_BASE,
    stallMs = 15_000,
    maxSseFailures = 2,
    reopenDelayMs = 1000,
    pollMinMs = 1000,
    pollMaxMs = 4000,
  } = opts;
  const ES: EventSourceCtor | undefined =
    opts.eventSource ?? (typeof EventSource !== 'undefined' ? (EventSource as unknown as EventSourceCtor) : undefined);
  const poll = opts.poll ?? ((id, after, signal) => api.pollEvents(id, after, signal));

  let lastSeq = opts.afterSeq ?? 0;
  let mode: 'sse' | 'polling' | 'closed' = ES ? 'sse' : 'polling';
  let es: EventSourceLike | null = null;
  let stallTimer: ReturnType<typeof setTimeout> | undefined;
  let reopenTimer: ReturnType<typeof setTimeout> | undefined;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let pollAbort: AbortController | null = null;
  let failures = 0;
  let openedSinceError = false;

  const finish = () => {
    if (mode === 'closed') return;
    stop();
    opts.onEnd?.();
  };

  const stop = () => {
    mode = 'closed';
    clearTimeout(stallTimer);
    clearTimeout(reopenTimer);
    clearTimeout(pollTimer);
    pollAbort?.abort();
    es?.close();
    es = null;
  };

  // De-dupe by seq: reconnects and the SSE->polling handover can replay events.
  const deliver = (e: UiEvent) => {
    if (mode === 'closed' || e.seq <= lastSeq) return;
    lastSeq = e.seq;
    opts.onEvent(e);
    if (e.type === 'done') finish();
  };

  const armStall = () => {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => sseFailed(), stallMs);
  };

  const sseFailed = () => {
    if (mode !== 'sse') return;
    clearTimeout(stallTimer);
    es?.close();
    es = null;
    failures += 1;
    if (failures >= maxSseFailures) {
      startPolling();
    } else {
      reopenTimer = setTimeout(openSse, reopenDelayMs);
    }
  };

  function openSse() {
    if (mode !== 'sse' || !ES) return;
    // Browser auto-reconnects send Last-Event-ID; manual reopens use ?after= instead.
    const source = new ES(`${baseUrl}/runs/${runId}/events?after=${lastSeq}`);
    es = source;
    openedSinceError = false;
    armStall();
    source.onopen = () => {
      openedSinceError = true;
      failures = 0;
      armStall();
    };
    source.addEventListener('heartbeat', () => armStall());
    for (const type of EVENT_TYPES) {
      source.addEventListener(type, (ev) => {
        armStall();
        try {
          const parsed = parseUiEvent(JSON.parse(ev.data));
          if (parsed) deliver(parsed);
        } catch {
          /* ignore malformed frame; seq gap is healed by the next resume */
        }
      });
    }
    source.onerror = () => {
      if (mode !== 'sse' || es !== source) return;
      if (openedSinceError) {
        // Normal window close; the browser is about to reconnect on its own.
        openedSinceError = false;
        failures = 0;
        armStall();
        if (source.readyState === CLOSED) sseFailed();
        return;
      }
      // Never opened since the last error: refused / non-200 (e.g. 503) / network down.
      sseFailed();
    };
  }

  function startPolling() {
    if (mode === 'closed') return;
    mode = 'polling';
    let delay = pollMinMs;
    let errors = 0;
    const tick = async () => {
      if (mode !== 'polling') return;
      pollAbort = new AbortController();
      try {
        const res = await poll(runId, lastSeq, pollAbort.signal);
        errors = 0;
        res.events.forEach(deliver);
        if (mode !== 'polling') return;
        if (res.done) return finish();
        // Back off while idle, snap back to fast polling when events flow.
        delay = res.events.length > 0 ? pollMinMs : Math.min(pollMaxMs, Math.round(delay * 1.5));
      } catch (err) {
        if (mode !== 'polling') return;
        const status = (err as { status?: number }).status;
        errors += 1;
        if (status === 404 || errors >= 5) {
          stop();
          opts.onError?.(err instanceof Error ? err : new Error(String(err)));
          return;
        }
        delay = Math.min(pollMaxMs, delay * 2);
      }
      pollTimer = setTimeout(() => void tick(), delay);
    };
    void tick();
  }

  if (mode === 'sse') openSse();
  else startPolling();

  return { close: stop, mode: () => mode };
}
