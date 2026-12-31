import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { AgentChat } from '../features/agent-chat/AgentChat.tsx';
import { createFakeRuntime } from './fakeRuntime.ts';

describe('Trace tab rounds', () => {
  it('lists each model round and shows the context of the last one', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime();
    render(<AgentChat runtime={fake.runtime} />);
    await screen.findByRole('heading', { name: 'Test Agent' });
    await user.type(screen.getByPlaceholderText(/^Message the agent/), 'Go{Enter}');
    await waitFor(() => expect(fake.runs[0]?.handlers).toBeTruthy());
    act(() => {
      const run = fake.lastRun();
      run.emit(
        { type: 'usage', input: 1000, output: 200, genMs: 2000, ttftMs: 455 },
        { type: 'text_delta', itemId: 'm', delta: 'Done.' },
        { type: 'usage', input: 1300, output: 100, genMs: 1000, ttftMs: 1200 },
      );
      run.finish();
    });
    await user.click(within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('button', { name: 'Trace' }));
    const inspector = within(screen.getByLabelText('Inspector'));
    const value = (label: string) => inspector.getByText(label).nextElementSibling;
    expect(value('Context used')).toHaveTextContent('1,400');
    expect(value('Total input')).toHaveTextContent('2,300');
    expect(value('Total output')).toHaveTextContent('300');
    expect(value('Speed')).toHaveTextContent('100.0 tok/s');
    const rows = within(inspector.getByRole('table', { name: 'Model rounds' })).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))).toEqual([
      ['1', '1,000', '200', '100.0', '455ms'],
      ['2', '1,300', '100', '100.0', '1.2s'],
    ]);
  });
});
