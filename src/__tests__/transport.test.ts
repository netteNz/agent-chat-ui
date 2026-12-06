import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UiEvent } from '../features/agent-chat/runtime/events.ts';
import {
  subscribeRun,
  type EventSourceLike,
  type PollResult,
} from '../features/agent-chat/runtime/transport.ts';

class FakeES implements EventSourceLike {
  static instances: FakeES[] = [];
  readyState = 0;
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  closed = false;
  private listeners = new Map<string, ((ev: MessageEvent<string>) => void)[]>();
  constructor(public url: string) {
    FakeES.instances.push(this);
  }
  addEventListener(type: string, l: (ev: MessageEvent<string>) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), l]);
  }
  close() {
    this.closed = true;
    this.readyState = 2;
  }
  open() {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }
  emit(type: string, data: unknown) {
    for (const l of this.listeners.get(type) ?? []) {
      l(new MessageEvent(type, { data: JSON.stringify(data) }));
    }
  }
  error(closed = false) {
    if (closed) this.readyState = 2;
    this.onerror?.(new Event('error'));
  }
}

const text = (seq: number): UiEvent => ({ seq, at: 0, type: 'text_delta', itemId: 'm', delta: String(seq) });
const done = (seq: number): UiEvent => ({ seq, at: 0, type: 'done', status: 'completed' });
const last = () => FakeES.instances[FakeES.instances.length - 1]!;

describe('subscribeRun', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeES.instances = [];
  });
  afterEach(() => vi.useRealTimers());

  const base = { runId: 'run_1', baseUrl: '/api', eventSource: FakeES };

  it('delivers SSE events, de-duplicates by seq and ends on done', () => {
    const seen: number[] = [];
    const onEnd = vi.fn();
    subscribeRun({ ...base, onEvent: (e) => seen.push(e.seq), onEnd });
    const es = last();
    expect(es.url).toBe('/api/runs/run_1/events?after=0');
    es.open();
    es.emit('text_delta', text(1));
    es.emit('text_delta', text(2));
    es.emit('text_delta', text(2)); // replay after a reconnect
    es.emit('done', done(3));
    expect(seen).toEqual([1, 2, 3]);
    expect(onEnd).toHaveBeenCalledOnce();
    expect(es.closed).toBe(true);
  });

  it('treats a server window close (error after open) as normal and keeps SSE', () => {
    const sub = subscribeRun({ ...base, onEvent: () => {} });
    for (let i = 0; i < 4; i++) {
      const es = last();
      es.open();
      es.error(); // window ended; browser auto-reconnects the same object
    }
    expect(sub.mode()).toBe('sse');
    sub.close();
  });

  it('resumes from the last seq when reopening after a failure', () => {
    const sub = subscribeRun({ ...base, afterSeq: 0, onEvent: () => {} });
    const es = last();
    es.open();
    es.emit('text_delta', text(1));
    es.emit('text_delta', text(2));
    es.error(); // window close, stays open
    const second = last();
    expect(second).toBe(es);
    // Refused reconnect: no open in between -> counts as failure #1 and reopens with ?after=2
    es.error(true);
    vi.advanceTimersByTime(1000);
    expect(last().url).toBe('/api/runs/run_1/events?after=2');
    sub.close();
  });

  it('switches to polling after 2 consecutive failures and keeps de-duplicating', async () => {
    const seen: number[] = [];
    const poll = vi
      .fn<(id: string, after: number, s: AbortSignal) => Promise<PollResult>>()
      .mockResolvedValueOnce({ events: [text(1), text(2)], done: false })
      .mockResolvedValueOnce({ events: [text(2), text(3)], done: false })
      .mockResolvedValueOnce({ events: [done(4)], done: true });
    const onEnd = vi.fn();
    const sub = subscribeRun({ ...base, poll, onEvent: (e) => seen.push(e.seq), onEnd });
    last().error(true); // e.g. 503: never opened
    vi.advanceTimersByTime(1000);
    last().error(true);
    expect(sub.mode()).toBe('polling');
    await vi.advanceTimersByTimeAsync(0);
    expect(poll).toHaveBeenLastCalledWith('run_1', 0, expect.any(AbortSignal));
    await vi.advanceTimersByTimeAsync(1000);
    expect(poll).toHaveBeenLastCalledWith('run_1', 2, expect.any(AbortSignal));
    await vi.advanceTimersByTimeAsync(1000);
    expect(seen).toEqual([1, 2, 3, 4]);
    expect(onEnd).toHaveBeenCalledOnce();
    expect(sub.mode()).toBe('closed');
  });

  it('treats >stallMs without events or heartbeats as a failure; heartbeats keep it alive', () => {
    const sub = subscribeRun({ ...base, stallMs: 15_000, onEvent: () => {} });
    const es = last();
    es.open();
    vi.advanceTimersByTime(14_000);
    es.emit('heartbeat', {});
    vi.advanceTimersByTime(14_000);
    expect(es.closed).toBe(false);
    vi.advanceTimersByTime(2_000); // stalled
    expect(es.closed).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(FakeES.instances).toHaveLength(2);
    sub.close();
  });

  it('reports an expired run (404) while polling', async () => {
    const onError = vi.fn();
    const poll = vi.fn().mockRejectedValue(Object.assign(new Error('gone'), { status: 404 }));
    subscribeRun({ runId: 'run_1', baseUrl: '/api', eventSource: undefined, poll, onEvent: () => {}, onError });
    await vi.advanceTimersByTimeAsync(0);
    // No EventSource ctor provided and none global in jsdom -> polling immediately.
    expect(onError).toHaveBeenCalledOnce();
  });
});
