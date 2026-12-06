import { describe, expect, it } from 'vitest';
import { parseUiEvent, type UiEvent } from '../features/agent-chat/runtime/events.ts';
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
      'approval_required', 'consent_required', 'text_delta', 'citation', 'usage', 'done', 'error',
    ]) {
      expect(types.has(t as UiEvent['type'])).toBe(true);
    }
  });

  it('rejects malformed and unknown events', () => {
    expect(parseUiEvent(null)).toBeNull();
    expect(parseUiEvent({ seq: 1, at: 0, type: 'nope' })).toBeNull();
    expect(parseUiEvent({ seq: 1, at: 0, type: 'text_delta', delta: 'x' })).toBeNull();
    expect(parseUiEvent({ type: 'reasoning_done' })).toBeNull();
  });
});
