import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeRuntime } from './fakeRuntime.ts';

const PANE = '../features/benchmarks/BenchmarksPane.tsx';

beforeEach(() => {
  // AgentChat holds the lazy pane at module level, so each case needs a fresh copy of it.
  vi.resetModules();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ enabled: true }), { status: 200 })),
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.doUnmock(PANE);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Benchmarks failures', () => {
  it.each([
    [
      'the chunk fails to load',
      () => {
        throw new TypeError('Failed to fetch dynamically imported module');
      },
    ],
    [
      'the pane throws while rendering',
      () => ({
        BenchmarksPane: () => {
          throw new Error('boom');
        },
      }),
    ],
  ])('keeps the chat usable when %s', async (_, factory) => {
    vi.doMock(PANE, factory);
    const { AgentChat } = await import('../features/agent-chat/AgentChat.tsx');
    const user = userEvent.setup();
    render(<AgentChat runtime={createFakeRuntime().runtime} />);
    const button = await screen.findByRole('button', { name: 'Benchmarks' });

    await user.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('Benchmarks couldn’t be shown.');
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeInTheDocument();

    await user.click(button);
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Reload page' })).not.toBeInTheDocument();
    await user.type(screen.getByRole('combobox', { name: 'Message' }), 'still here');
    expect(screen.getByRole('combobox', { name: 'Message' })).toHaveValue('still here');
  });
});
