import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHttpRuntime } from '../features/agent-chat/runtime/adapter.ts';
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

describe('approve conflict handling', () => {
  const respond = (status: number, body: unknown) =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));

  it('turns a 409 with a boolean `approved` into an outcome instead of an error', async () => {
    respond(409, { message: 'already decided', approved: false });
    await expect(createHttpRuntime().approve('r', 'a', true)).resolves.toEqual({
      alreadyResolved: true,
      approved: false,
    });
  });

  it('still throws for 404 (today\'s backend), and for a 409 without a boolean', async () => {
    respond(404, { message: 'not found' });
    await expect(createHttpRuntime().approve('r', 'a', true)).rejects.toMatchObject({ status: 404 });
    respond(409, { message: 'busy', approved: 'yes' });
    await expect(createHttpRuntime().approve('r', 'a', true)).rejects.toMatchObject({ status: 409 });
  });
});

describe('multi-model API helpers', () => {
  it('calls GET /models without CSRF header and sends optional model/vaultTools on createConversation', async () => {
    const fn = stubFetch();
    await api.listModels();
    expect(fn).toHaveBeenLastCalledWith('/api/models', expect.objectContaining({ headers: expect.any(Headers) }));
    expect(headersOf(fn).get('X-Agent-Client')).toBeNull();

    fn.mockClear();
    await api.createConversation('Code help', { model: 'qwen3-coder-30b', vaultTools: false });
    const bodyWithOpts = JSON.parse(
      String((fn.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    ) as Record<string, unknown>;
    expect(bodyWithOpts).toEqual({
      title: 'Code help',
      model: 'qwen3-coder-30b',
      vaultTools: false,
    });

    fn.mockClear();
    await api.createConversation('Plain chat');
    const plainBody = JSON.parse(
      String((fn.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    ) as Record<string, unknown>;
    expect(plainBody).toEqual({ title: 'Plain chat' });
  });

  it('returns null from runtime.listModels on 404 and rethrows other errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 })),
    );
    await expect(createHttpRuntime().listModels?.()).resolves.toBeNull();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ message: 'boom' }), { status: 500 })),
    );
    await expect(createHttpRuntime().listModels?.()).rejects.toMatchObject({ status: 500 });
  });
});
