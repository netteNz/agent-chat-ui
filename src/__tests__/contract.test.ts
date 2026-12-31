import { describe, expect, it } from 'vitest';
import { parseUiEvent, type UiEvent } from '../features/agent-chat/runtime/events.ts';
import { normalizeBase } from '../features/agent-chat/runtime/api.ts';
// Vendored copy of agent-chat-api's tests/fixtures/ui_events.json (the backend owns it and its
// Pydantic models validate the same file). When the contract changes, update both repos.
import raw from './fixtures/ui_events.json?raw';

describe('UiEvent contract', () => {
  const fixture = JSON.parse(raw) as unknown[];

  it('parses every event in the shared fixture', () => {
    expect(fixture.length).toBeGreaterThan(10);
    for (const e of fixture) expect(parseUiEvent(e)).not.toBeNull();
  });

  it('covers every event type', () => {
    const types = new Set(fixture.map((e) => (e as UiEvent).type));
    for (const t of [
      'run_started', 'reasoning_delta', 'reasoning_done', 'tool_started', 'tool_completed',
      'approval_required', 'approval_resolved', 'consent_required', 'text_delta', 'citation', 'usage', 'done', 'error',
    ]) {
      expect(types.has(t as UiEvent['type'])).toBe(true);
    }
  });

  it('rejects malformed and unknown events', () => {
    expect(parseUiEvent(null)).toBeNull();
    expect(parseUiEvent({ seq: 1, at: 0, type: 'nope' })).toBeNull();
    expect(parseUiEvent({ seq: 1, at: 0, type: 'text_delta', delta: 'x' })).toBeNull();
    expect(parseUiEvent({ type: 'reasoning_done' })).toBeNull();
    // Names every object inherits must not pass for event types.
    for (const type of ['constructor', 'toString', '__proto__']) {
      expect(parseUiEvent({ seq: 1, at: 0, type })).toBeNull();
    }
  });

  it('accepts approval_resolved with any source, and rejects a malformed one', () => {
    const ok = { seq: 1, at: 0, type: 'approval_resolved', id: 'a', approved: false };
    expect(parseUiEvent({ ...ok, source: 'timeout' })).not.toBeNull();
    expect(parseUiEvent({ ...ok, source: 'some-future-source' })).not.toBeNull();
    expect(parseUiEvent({ ...ok, source: 'web', approved: 'yes' })).toBeNull();
    expect(parseUiEvent({ ...ok, source: 'web', id: 7 })).toBeNull();
    expect(parseUiEvent({ ...ok })).toBeNull();
  });

  it('accepts usage with or without the timing fields, and rejects mistyped ones', () => {
    const old = { seq: 1, at: 0, type: 'usage', input: 1, output: 2 };
    expect(parseUiEvent(old)).not.toBeNull();
    expect(parseUiEvent({ ...old, genMs: null, promptMs: null, ttftMs: null, cached: null })).not.toBeNull();
    for (const key of ['genMs', 'promptMs', 'ttftMs', 'cached']) {
      expect(parseUiEvent({ ...old, [key]: 12 })).not.toBeNull();
      expect(parseUiEvent({ ...old, [key]: '12' })).toBeNull();
    }
  });

  it('rejects out-of-contract enum values and mistyped optional fields', () => {
    expect(parseUiEvent({ seq: 1, at: 0, type: 'done', status: 'garbage' })).toBeNull();
    expect(parseUiEvent({ seq: 1, at: 0, type: 'tool_started', id: 't', kind: 'unknown', name: 'n' })).toBeNull();
    expect(parseUiEvent({ seq: 1, at: 0, type: 'tool_completed', id: 't', status: 'running' })).toBeNull();
    expect(parseUiEvent({ seq: 1, at: 0, type: 'done', status: 'failed', reason: 42 })).toBeNull();
    // Absent or null optional fields stay valid.
    expect(parseUiEvent({ seq: 1, at: 0, type: 'done', status: 'failed', reason: null })).not.toBeNull();
  });
});

describe('API base', () => {
  it('defaults to /api and appends /api to a bare backend host', () => {
    expect(normalizeBase(undefined)).toBe('/api');
    expect(normalizeBase('https://backend.example.com')).toBe('https://backend.example.com/api');
    expect(normalizeBase('https://backend.example.com/')).toBe('https://backend.example.com/api');
    expect(normalizeBase('https://backend.example.com/api/')).toBe('https://backend.example.com/api');
  });
});
