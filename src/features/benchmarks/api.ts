import { API_BASE, ApiError } from '../agent-chat/runtime/api.ts';
import type { EventSourceCtor, EventSourceLike } from '../agent-chat/runtime/transport.ts';
import type {
  BenchmarkEvent,
  BenchmarkEventType,
  BenchmarkRunSummary,
  BenchmarkStatusResponse,
  JobStatus,
  ManifestsResponse,
  StartRunPayload,
} from './types.ts';

/** Same conventions as the chat client: CSRF header on writes, `{message}` error bodies. */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if ((init?.method ?? 'GET') !== 'GET') headers.set('X-Agent-Client', 'web');
  const res = await fetch(`${API_BASE}/benchmarks${path}`, { ...init, headers });
  if (!res.ok) {
    const parsed: unknown = await res.json().catch(() => null);
    const body =
      typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : undefined;
    const message =
      typeof body?.message === 'string' && body.message
        ? body.message
        : res.statusText || `HTTP ${res.status}`;
    throw new ApiError(res.status, message, body);
  }
  return (await res.json()) as T;
}

/** The contract gives the row type but not the envelope, so accept a bare list or a wrapped one. */
function unwrapRuns(body: unknown): BenchmarkRunSummary[] {
  if (Array.isArray(body)) return body as BenchmarkRunSummary[];
  const wrapped = body as { runs?: unknown; results?: unknown } | null;
  const list = wrapped?.runs ?? wrapped?.results;
  if (Array.isArray(list)) return list as BenchmarkRunSummary[];
  throw new Error('Unexpected response from the results endpoint.');
}

const runPath = (jobId: string) => `/runs/${encodeURIComponent(jobId)}`;

export const benchmarksApi = {
  status: () => request<BenchmarkStatusResponse>('/status'),
  manifests: () => request<ManifestsResponse>('/manifests'),
  results: async () => unwrapRuns(await request<unknown>('/results')),
  start: (payload: StartRunPayload) =>
    request<{ jobId: string; status: 'running' }>('/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  cancel: (jobId: string) =>
    request<{ status: JobStatus }>(`${runPath(jobId)}/cancel`, { method: 'POST' }),
  pollEvents: (jobId: string, after: number, signal?: AbortSignal) =>
    request<{ events: unknown[]; done: boolean }>(`${runPath(jobId)}/events?after=${after}`, {
      signal,
    }),
};

const PROBE_MIN_MS = 1000;
const PROBE_MAX_MS = 30_000;

/**
 * Whether this backend offers benchmarks, or null while it can't say. Cloud deploys answer 404,
 * and a static host may answer 200 with HTML: both mean no. No connection, or a 5xx from the proxy
 * in front, only means that the backend isn't up yet.
 */
async function probeBenchmarks(): Promise<boolean | null> {
  try {
    return (await benchmarksApi.status()).enabled === true;
  } catch (e) {
    if (e instanceof ApiError) return e.status >= 500 ? null : false;
    return e instanceof TypeError ? null : false; // fetch rejects with a TypeError
  }
}

/** Ask until the backend gives an answer, and report a yes. Returns a stop function. */
export function watchBenchmarks(onAvailable: () => void): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ask = async (delay: number) => {
    const available = await probeBenchmarks();
    if (stopped) return;
    if (available) onAvailable();
    else if (available === null) {
      timer = setTimeout(() => void ask(Math.min(PROBE_MAX_MS, delay * 2)), delay);
    }
  };
  void ask(PROBE_MIN_MS);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

// ---- event stream ---------------------------------------------------------

const EVENT_TYPES: BenchmarkEventType[] = [
  'sweep_start', 'model_start', 'task_start', 'turn_done', 'task_done',
  'model_done', 'gpu_tick', 'sweep_done', 'error',
];

const STALL_MS = 15_000;
const POLL_MIN_MS = 1000;
const POLL_MAX_MS = 4000;
const CLOSED = 2; // EventSource.CLOSED

export interface SubscribeBenchmarkOptions {
  jobId: string;
  afterSeq: number;
  onEvent: (e: BenchmarkEvent) => void;
  /** Polling reached the end of the log. A run killed outright ends here with no `sweep_done`. */
  onEnd: () => void;
  /** 401/403/404: the run can't be followed any more. Everything else is retried. */
  onLost: (err: ApiError) => void;
  /** false while polls are failing and being retried, true once one succeeds. */
  onConnection: (connected: boolean) => void;
}

/** EventSource first, then JSON polling for the rest of the run. Returns an unsubscribe function. */
export function subscribeBenchmark(opts: SubscribeBenchmarkOptions): () => void {
  let lastSeq = opts.afterSeq;
  let closed = false;
  let polling = false;
  let es: EventSourceLike | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: AbortController | null = null;
  /** The current SSE connection delivered a new event or a heartbeat; see onerror. */
  let progressed = false;

  const stop = () => {
    closed = true;
    clearTimeout(timer);
    abort?.abort();
    es?.close();
    es = null;
  };

  const ingest = (raw: unknown) => {
    const e = raw as { seq?: unknown; type?: unknown } | null;
    // Reconnects and the handover to polling replay events, so de-duplicate by seq.
    if (closed || typeof e?.seq !== 'number' || e.seq <= lastSeq) return;
    lastSeq = e.seq;
    progressed = true;
    if (!EVENT_TYPES.includes(e.type as BenchmarkEventType)) return;
    opts.onEvent(raw as BenchmarkEvent);
    if (e.type === 'sweep_done') stop();
  };

  const startPolling = () => {
    if (closed || polling) return;
    polling = true;
    clearTimeout(timer);
    es?.close();
    es = null;
    let delay = POLL_MIN_MS;
    const tick = async () => {
      abort = new AbortController();
      try {
        const res = await benchmarksApi.pollEvents(opts.jobId, lastSeq, abort.signal);
        if (closed) return;
        opts.onConnection(true);
        const before = lastSeq;
        if (Array.isArray(res.events)) res.events.forEach(ingest);
        if (closed) return; // sweep_done was in this batch
        if (res.done) {
          stop();
          opts.onEnd();
          return;
        }
        delay = lastSeq > before ? POLL_MIN_MS : Math.min(POLL_MAX_MS, delay * 1.5);
      } catch (err) {
        if (closed) return;
        if (err instanceof ApiError && [401, 403, 404].includes(err.status)) {
          stop();
          opts.onLost(err);
          return;
        }
        opts.onConnection(false);
        delay = Math.min(POLL_MAX_MS, delay * 2);
      }
      timer = setTimeout(() => void tick(), delay);
    };
    void tick();
  };

  const armStall = () => {
    clearTimeout(timer);
    timer = setTimeout(startPolling, STALL_MS);
  };

  const ES =
    typeof EventSource === 'undefined' ? undefined : (EventSource as unknown as EventSourceCtor);
  if (!ES) {
    startPolling();
    return stop;
  }

  const source = new ES(
    `${API_BASE}/benchmarks${runPath(opts.jobId)}/events?after=${lastSeq}`,
  );
  es = source;
  armStall();

  const onFrame = (ev: MessageEvent<string>) => {
    if (closed || polling) return;
    armStall();
    let raw: unknown;
    try {
      raw = JSON.parse(ev.data);
    } catch {
      return; // malformed frame: skip it
    }
    ingest(raw);
  };
  source.onopen = () => {
    if (!closed && !polling) armStall();
  };
  source.addEventListener('heartbeat', () => {
    if (closed || polling) return;
    progressed = true;
    armStall();
  });
  for (const type of EVENT_TYPES) {
    // The harness's own `error` event shares its name with EventSource's connection error and
    // arrives on the same listeners, so that one is handled in onerror alone.
    if (type !== 'error') source.addEventListener(type, onFrame);
  }
  source.onerror = (ev) => {
    if (closed || polling) return;
    if (typeof (ev as MessageEvent<unknown>).data === 'string') {
      onFrame(ev as MessageEvent<string>);
      return;
    }
    // A server that ends each SSE window on a timer lands here after a healthy connection, and the
    // browser reconnects by itself. A connection that brought nothing new would only loop (refused,
    // or a finished log), and polling can tell those two apart.
    if (progressed && source.readyState !== CLOSED) {
      progressed = false;
      armStall();
    } else {
      startPolling();
    }
  };
  return stop;
}
