import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AgentChat } from '../features/agent-chat/AgentChat.tsx';
import type {
  AgentRuntime,
  AgentStreamEvent,
  RunTurnInput,
} from '../features/agent-chat/runtime/adapter.ts';
import { createMockRuntime } from '../features/agent-chat/runtime/mockRuntime.ts';
import { triggerResizeObserverWidth } from './setup.ts';

function createControlledRuntime() {
  const gates: Array<{
    prompt: string;
    signal: AbortSignal;
    push: (event: AgentStreamEvent) => void;
    finish: () => void;
  }> = [];

  const runtime: AgentRuntime = {
    async *runTurn({ prompt, signal }: RunTurnInput) {
      const queue: AgentStreamEvent[] = [];
      let notify: (() => void) | null = null;
      let done = false;

      const push = (event: AgentStreamEvent) => {
        queue.push(event);
        notify?.();
        notify = null;
      };

      const finish = () => {
        done = true;
        notify?.();
        notify = null;
      };

      signal.addEventListener('abort', () => {
        done = true;
        notify?.();
        notify = null;
      });

      gates.push({ prompt, signal, push, finish });

      while (!done || queue.length > 0) {
        if (signal.aborted) return;
        if (queue.length > 0) {
          const next = queue.shift()!;
          yield next;
        } else {
          await new Promise<void>((res) => {
            notify = res;
          });
        }
      }
    },
  };

  return { runtime, gates };
}

describe('AgentChat Integration', () => {
  it('renders seeded EMEA Q3 revenue review in chat-first layout and switches layouts with URL sync', async () => {
    const user = userEvent.setup();
    const { container } = render(<AgentChat />);

    const root = container.firstElementChild as HTMLElement;
    expect(root).toHaveAttribute('data-layout', 'chat-first');
    expect(screen.getByLabelText('Conversations')).toBeInTheDocument();
    expect(screen.getByLabelText('Inspector')).toBeInTheDocument();
    expect(screen.getAllByText('EMEA Q3 revenue review').length).toBeGreaterThanOrEqual(2);
    expect(within(screen.getByLabelText('Inspector')).getByText('$41.2M')).toBeInTheDocument();

    const layoutTabs = screen.getByRole('tablist', { name: 'Workspace layout' });

    // Switch to artifact-first: collapses history sidebar by default
    await user.click(within(layoutTabs).getByRole('tab', { name: 'Artifact' }));
    expect(root).toHaveAttribute('data-layout', 'artifact-first');
    expect(window.location.search).toContain('layout=artifact-first');
    expect(screen.queryByLabelText('Conversations')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Inspector')).toBeInTheDocument();

    // Switch to focus: restores history and closes inspector by default
    await user.click(within(layoutTabs).getByRole('tab', { name: 'Focus' }));
    expect(root).toHaveAttribute('data-layout', 'focus');
    expect(window.location.search).toContain('layout=focus');
    expect(screen.getByLabelText('Conversations')).toBeInTheDocument();
    expect(screen.queryByLabelText('Inspector')).not.toBeInTheDocument();
  });

  it('reads initial layout from ?layout= query param', () => {
    window.history.replaceState(null, '', '/?layout=focus');
    const { container } = render(<AgentChat />);
    expect(container.firstElementChild).toHaveAttribute('data-layout', 'focus');
    expect(screen.queryByLabelText('Inspector')).not.toBeInTheDocument();
  });

  it('auto-collapses history (<1200px) and inspector (<1000px) via ResizeObserver unless user overrides', async () => {
    const user = userEvent.setup();
    render(<AgentChat />);

    expect(screen.getByLabelText('Conversations')).toBeInTheDocument();
    expect(screen.getByLabelText('Inspector')).toBeInTheDocument();

    act(() => {
      triggerResizeObserverWidth(1100);
    });
    expect(screen.queryByLabelText('Conversations')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Inspector')).toBeInTheDocument();

    act(() => {
      triggerResizeObserverWidth(900);
    });
    expect(screen.queryByLabelText('Conversations')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Inspector')).not.toBeInTheDocument();

    // User manually overrides by opening Chats on narrow viewport
    await user.click(screen.getByRole('button', { name: 'Show chats' }));
    expect(screen.getByLabelText('Conversations')).toBeInTheDocument();
  });

  it('links "Open in trace" from ToolCallGroup directly to the matching TraceSpan', async () => {
    const user = userEvent.setup();
    render(<AgentChat layout="focus" />);

    expect(screen.queryByLabelText('Inspector')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /run_sql/ }));
    await user.click(screen.getByRole('button', { name: /Open in trace/ }));

    const inspector = screen.getByLabelText('Inspector');
    expect(inspector).toBeInTheDocument();
    expect(within(inspector).getByRole('tab', { name: /Trace/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(
      within(inspector).getByText('6 rows → result_7f3c (open in Data)'),
    ).toBeInTheDocument();
  });

  it('streams a drill-down turn via AgentRuntime and upgrades dashboard to v3', async () => {
    const user = userEvent.setup();
    const fastRuntime = createMockRuntime({ speedMultiplier: 0 });
    render(<AgentChat runtime={fastRuntime} />);

    expect(screen.queryByText('Slipped renewals')).toBeInTheDocument(); // KPI label
    expect(screen.queryByText('New in v3')).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: /Drill into the nine slipped DACH renewals/,
      }),
    );

    await waitFor(() => {
      expect(screen.getByText('New in v3')).toBeInTheDocument();
    });
    expect(screen.getAllByText('Kessler Logistik GmbH')).toHaveLength(2);
    expect(screen.getByText(/six already have signed order forms/i)).toBeInTheDocument();
  });

  it('supports Stop cancellation, Retry, message queueing, and natural queue drain', async () => {
    const user = userEvent.setup();
    const { runtime, gates } = createControlledRuntime();
    render(<AgentChat runtime={runtime} />);

    const textarea = screen.getByPlaceholderText(/Ask about your data/);
    await user.type(textarea, 'First question{Enter}');

    await waitFor(() => expect(gates).toHaveLength(1));
    expect(screen.getByText('Working')).toBeInTheDocument();

    act(() => {
      gates[0]!.push({ type: 'thinking_delta', text: 'Analyzing' });
      gates[0]!.push({
        type: 'tool_start',
        tool: {
          id: 't-live',
          name: 'run_sql',
          target: 'fct_orders',
          status: 'running',
        },
      });
    });

    // Queue a second prompt while running
    await user.type(screen.getByPlaceholderText(/Add a follow-up/), 'Queued second{Enter}');
    expect(screen.getByText('Queued · 1')).toBeInTheDocument();
    expect(screen.getByText('Queued second')).toBeInTheDocument();

    // Stop the active run
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect(screen.getByText('Stopped by you')).toBeInTheDocument();
    expect(screen.getByText('Cancelled')).toBeInTheDocument();
    // Queue must not auto-drain after Stop
    expect(gates).toHaveLength(1);

    // Retry the stopped turn and let it finish so the queued message auto-drains
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(gates).toHaveLength(2));

    act(() => {
      gates[1]!.push({ type: 'thinking_done', duration: '2s' });
      gates[1]!.push({
        type: 'block_start',
        block: { type: 'p', parts: [{ text: 'First completed.' }] },
      });
      gates[1]!.push({ type: 'done', meta: '2.0s · 1k tokens' });
      gates[1]!.finish();
    });

    await waitFor(
      () => {
        expect(gates).toHaveLength(3);
      },
      { timeout: 2000 },
    );
    expect(gates[2]!.prompt).toBe('Queued second');
  });

  it('supports / command and @ mention CommandMenu with keyboard navigation and chip addition', async () => {
    const user = userEvent.setup();
    render(<AgentChat />);

    const textarea = screen.getByPlaceholderText(/Ask about your data/);
    await user.type(textarea, '/');

    expect(screen.getByText('Commands')).toBeInTheDocument();
    const firstOption = screen.getByRole('option', { name: /\/chart/ });
    expect(firstOption).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowDown}{Enter}');
    expect(textarea).toHaveValue('/sql ');

    await user.clear(textarea);
    await user.type(textarea, '@fct_');
    expect(screen.getByText('Add context')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByText('Add context')).not.toBeInTheDocument();

    // Also test adding context from Inspector Files tab
    const inspector = screen.getByLabelText('Inspector');
    await user.click(within(inspector).getByRole('tab', { name: /Files/ }));
    await user.type(
      within(inspector).getByPlaceholderText('Search tables and files'),
      'dim_fx_rates',
    );
    await user.click(within(inspector).getByRole('button', { name: 'Add to context' }));
    expect(
      within(inspector).getByRole('button', { name: 'In context' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove dim_fx_rates' })).toBeInTheDocument();
  });

  it('supports New analysis empty state and Artifact view switching', async () => {
    const user = userEvent.setup();
    render(<AgentChat />);

    const inspector = screen.getByLabelText('Inspector');
    await user.click(within(inspector).getByRole('tab', { name: 'Report' }));
    expect(
      within(inspector).getByText('Prepared for the CFO · Draft · FY26 Q3 close'),
    ).toBeInTheDocument();

    await user.click(within(inspector).getByRole('tab', { name: 'Data' }));
    expect(within(inspector).getByText('result_7f3c')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /New analysis/ }));
    expect(screen.getByText('What do you want to analyze?')).toBeInTheDocument();
    expect(screen.getByText('Explain a metric change')).toBeInTheDocument();
  });

  it('supports Copy, feedback toggles, and ⌘ N shortcut', async () => {
    const user = userEvent.setup();
    render(<AgentChat />);

    const copyBtn = screen.getByRole('button', { name: 'Copy' });
    await user.click(copyBtn);
    expect(copyBtn.querySelector('.lucide-check')).toBeInTheDocument();

    const upBtn = screen.getByRole('button', { name: 'Good response' });
    await user.click(upBtn);
    expect(upBtn).toHaveStyle({ color: 'var(--accent-text)' });
    await user.click(upBtn);
    expect(upBtn).not.toHaveStyle({ color: 'var(--accent-text)' });

    await user.keyboard('{Meta>}n{/Meta}');
    expect(screen.getByText('What do you want to analyze?')).toBeInTheDocument();
  });
});
