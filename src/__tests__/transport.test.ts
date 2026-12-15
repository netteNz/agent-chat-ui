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

  describe('unknown and malformed events', () => {
    it('skips them on SSE but still advances the cursor', () => {
      const seen: number[] = [];
      subscribeRun({ ...base, onEvent: (e) => seen.push(e.seq) });
      const es = last();
      es.open();
      es.emit('text_delta', text(1));
      es.emit('text_delta', { seq: 2, at: 0, type: 'from_the_future', x: 1 });
      es.emit('text_delta', { seq: 3, at: 0, type: 'text_delta' }); // malformed known event
      es.emit('text_delta', text(4));
      expect(seen).toEqual([1, 4]);
      es.error(true);
      vi.advanceTimersByTime(1000);
      expect(last().url).toBe('/api/runs/run_1/events?after=4');
    });

    it('skips them while polling, advances the cursor, and never refetches them', async () => {
      const seen: number[] = [];
      const poll = vi
        .fn<(id: string, after: number, s: AbortSignal) => Promise<PollResult>>()
        .mockResolvedValueOnce({
          events: [text(1), { seq: 2, at: 0, type: 'from_the_future' }, { seq: 3, type: 'text_delta' }, 'junk', null],
          done: false,
        })
        .mockResolvedValueOnce({ events: [{ seq: 5, at: 0, type: 'from_the_future' }], done: false })
        .mockResolvedValueOnce({ events: [done(6)], done: true });
      const onEnd = vi.fn();
      subscribeRun({ runId: 'run_1', baseUrl: '/api', eventSource: undefined, poll, onEvent: (e) => seen.push(e.seq), onEnd });
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(1000);
      await vi.advanceTimersByTimeAsync(1000);
      expect(poll.mock.calls.map((c) => c[1])).toEqual([0, 3, 5]);
      expect(seen).toEqual([1, 6]);
      expect(onEnd).toHaveBeenCalledOnce();
    });
  });

  describe('polling failures', () => {
    const pollOpts = { runId: 'run_1', baseUrl: '/api', eventSource: undefined } as const;
    const refused = () => new TypeError('Failed to fetch');
    const http = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

    it('survives about a minute of unreachable backend, then resumes from the last seq', async () => {
      const seen: number[] = [];
      let up = false;
      const poll = vi.fn<(id: string, after: number, s: AbortSignal) => Promise<PollResult>>(async (_id, after) => {
        if (!up) throw refused();
        return after === 0 ? { events: [text(1)], done: false } : { events: [done(2)], done: true };
      });
      const onError = vi.fn();
      const onEnd = vi.fn();
      subscribeRun({ ...pollOpts, poll, onEvent: (e) => seen.push(e.seq), onError, onEnd });
      await vi.advanceTimersByTimeAsync(55_000);
      expect(onError).not.toHaveBeenCalled();
      expect(poll.mock.calls.length).toBeGreaterThan(8); // retrying with backoff, not once
      up = true;
      await vi.advanceTimersByTimeAsync(5_000);
      expect(seen).toEqual([1, 2]);
      expect(onEnd).toHaveBeenCalledOnce();
      expect(onError).not.toHaveBeenCalled();
    });

    it.each([502, 503, 504])('treats a proxy %i like an unreachable backend', async (status) => {
      const poll = vi.fn().mockRejectedValue(http(status));
      const onError = vi.fn();
      subscribeRun({ ...pollOpts, poll, onEvent: () => {}, onError });
      await vi.advanceTimersByTimeAsync(50_000);
      expect(onError).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(15_000);
      expect(onError).toHaveBeenCalledOnce(); // gives up once the outage budget is spent
    });

    it('survives a poll response whose event list is malformed', async () => {
      const poll = vi
        .fn<(id: string, after: number, s: AbortSignal) => Promise<PollResult>>()
        .mockResolvedValueOnce({ done: false } as unknown as PollResult)
        .mockResolvedValue({ events: [done(1)], done: true });
      const onEnd = vi.fn();
      subscribeRun({ ...pollOpts, poll, onEvent: () => {}, onEnd });
      await vi.advanceTimersByTimeAsync(1_500); // normal idle backoff, not the outage one (2 s)
      expect(onEnd).toHaveBeenCalledOnce();
    });

    it('does not count time asleep against the outage budget', async () => {
      const poll = vi
        .fn<(id: string, after: number, s: AbortSignal) => Promise<PollResult>>()
        .mockRejectedValueOnce(refused()) // network drops as the laptop goes to sleep
        .mockRejectedValueOnce(refused()) // first request after waking, Wi-Fi not back yet
        .mockResolvedValue({ events: [done(1)], done: true });
      const onError = vi.fn();
      const onEnd = vi.fn();
      subscribeRun({ ...pollOpts, poll, onEvent: () => {}, onError, onEnd });
      await vi.advanceTimersByTimeAsync(0);
      vi.setSystemTime(Date.now() + 8 * 3600_000);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(onError).not.toHaveBeenCalled();
      expect(onEnd).toHaveBeenCalledOnce();
    });

    it('restarts the outage budget after a successful poll', async () => {
      let n = 0;
      const poll = vi.fn(async () => {
        n += 1;
        if (n === 12) return { events: [], done: false };
        if (n < 24) throw refused();
        return { events: [done(1)], done: true };
      });
      const onError = vi.fn();
      const onEnd = vi.fn();
      subscribeRun({ ...pollOpts, poll, onEvent: () => {}, onError, onEnd });
      await vi.advanceTimersByTimeAsync(120_000);
      expect(onError).not.toHaveBeenCalled();
      expect(onEnd).toHaveBeenCalledOnce();
    });

    it.each([401, 403, 404])('treats %i as definitive: no retry', async (status) => {
      const poll = vi.fn().mockRejectedValue(http(status));
      const onError = vi.fn();
      subscribeRun({ ...pollOpts, poll, onEvent: () => {}, onError });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(poll).toHaveBeenCalledOnce();
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ status }));
    });

    it('still gives up after 5 other failures in a row (e.g. 500)', async () => {
      const poll = vi.fn().mockRejectedValue(http(500));
      const onError = vi.fn();
      subscribeRun({ ...pollOpts, poll, onEvent: () => {}, onError });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(poll).toHaveBeenCalledTimes(5);
      expect(onError).toHaveBeenCalledOnce();
    });

    it('rides out a refused SSE reconnect into polling and resumes after the restart', async () => {
      const seen: number[] = [];
      let up = false;
      const poll = vi.fn<(id: string, after: number, s: AbortSignal) => Promise<PollResult>>(async (_id, after) => {
        if (!up) throw refused();
        return { events: [text(after + 1), done(after + 2)], done: true };
      });
      const onError = vi.fn();
      subscribeRun({ ...base, poll, onEvent: (e) => seen.push(e.seq), onError });
      const es = last();
      es.open();
      es.emit('text_delta', text(1));
      es.error(true); // backend died mid-stream: reconnects are refused
      await vi.advanceTimersByTimeAsync(1000);
      last().error(true);
      await vi.advanceTimersByTimeAsync(40_000);
      expect(onError).not.toHaveBeenCalled();
      up = true;
      await vi.advanceTimersByTimeAsync(5_000);
      expect(poll).toHaveBeenLastCalledWith('run_1', 1, expect.any(AbortSignal));
      expect(seen).toEqual([1, 2, 3]);
    });
  });
});
