import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../features/agent-chat/runtime/api.ts';

afterEach(() => vi.unstubAllGlobals());

function stubFetch() {
  const fn = vi.fn(async () => new Response(JSON.stringify({}), { status: 200 }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

const headersOf = (fn: ReturnType<typeof stubFetch>) =>
  new Headers((fn.mock.calls[0] as unknown as [string, RequestInit])[1].headers);

describe('api CSRF header', () => {
  it('sends X-Agent-Client on JSON and multipart non-GET requests', async () => {
    const fn = stubFetch();
    await api.createConversation('t');
    expect(headersOf(fn).get('X-Agent-Client')).toBe('web');
    expect(headersOf(fn).get('Content-Type')).toBe('application/json');
    fn.mockClear();
    await api.uploadFile(new File(['x'], 'x.txt'));
    expect(headersOf(fn).get('X-Agent-Client')).toBe('web');
  });

  it('does not add it to GET requests', async () => {
    const fn = stubFetch();
    await api.getAgent();
    expect(headersOf(fn).get('X-Agent-Client')).toBeNull();
  });
});
