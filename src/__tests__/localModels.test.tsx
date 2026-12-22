import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AgentChat } from '../features/agent-chat/AgentChat.tsx';
import type { ModelsResponse } from '../features/agent-chat/runtime/api.ts';
import type { Turn } from '../features/agent-chat/types.ts';
import { createFakeRuntime } from './fakeRuntime.ts';

const SAMPLE_MODELS: ModelsResponse = {
  defaultModel: 'foundry',
  models: [
    {
      id: 'foundry',
      label: 'Foundry Agent',
      backend: 'foundry',
      category: 'cloud',
      supportsFiles: true,
      supportsVault: true,
      defaultVault: true,
    },
    {
      id: 'qwen3-coder-30b',
      label: 'Qwen3-Coder 30B-A3B',
      backend: 'local',
      category: 'coding',
      supportsFiles: false,
      supportsVault: true,
      defaultVault: true,
    },
    {
      id: 'foundation-sec-8b',
      label: 'Foundation-Sec 8B',
      backend: 'local',
      category: 'cybersec',
      supportsFiles: false,
      supportsVault: true,
      defaultVault: false,
    },
    {
      id: 'qwen3guard-4b',
      label: 'Qwen3Guard 4B',
      backend: 'local',
      category: 'guardrail',
      supportsFiles: false,
      supportsVault: false,
      defaultVault: false,
    },
  ],
};

const ready = () => screen.findByRole('heading', { name: 'Test Agent' });

describe('AgentChat local multi-model routing', () => {
  it('hides the model picker when only a single model or no /models endpoint is available', async () => {
    const single = createFakeRuntime({
      models: { defaultModel: 'foundry', models: [SAMPLE_MODELS.models[0]!] },
    });
    const { unmount } = render(<AgentChat runtime={single.runtime} />);
    await ready();
    expect(screen.queryByLabelText('Model')).not.toBeInTheDocument();
    expect(screen.getByTestId('active-model-badge')).toHaveTextContent('Foundry Agent');
    unmount();

    const legacy = createFakeRuntime();
    render(<AgentChat runtime={legacy.runtime} />);
    await ready();
    expect(screen.queryByLabelText('Model')).not.toBeInTheDocument();
    expect(screen.queryByTestId('active-model-badge')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the Vault tools toggle for a single local model while keeping the model picker hidden', async () => {
    const singleLocal = createFakeRuntime({
      models: { defaultModel: 'qwen3-coder-30b', models: [SAMPLE_MODELS.models[1]!] },
    });
    render(<AgentChat runtime={singleLocal.runtime} />);
    await ready();

    expect(screen.queryByLabelText('Model')).not.toBeInTheDocument();
    expect(screen.getByTestId('active-model-badge')).toHaveTextContent('Qwen3-Coder 30B-A3B');
    expect(screen.getByRole('button', { name: 'Vault tools: On' })).toBeInTheDocument();
  });

  it('shows an empty-models notice with Retry and restores the model picker once available', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({
      models: { defaultModel: '', models: [] },
    });
    render(<AgentChat runtime={fake.runtime} />);
    await ready();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'No local models available. Start the local model router and retry.',
    );
    expect(screen.queryByLabelText('Model')).not.toBeInTheDocument();

    vi.mocked(fake.runtime.listModels!).mockResolvedValueOnce(SAMPLE_MODELS);
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));

    expect(await screen.findByLabelText('Model')).toBeInTheDocument();
    expect(
      screen.queryByText('No local models available. Start the local model router and retry.'),
    ).not.toBeInTheDocument();
    expect(fake.runtime.listModels).toHaveBeenCalledTimes(2);
  });

  it('selects a local model, updates vault tools defaults, and sends options on createConversation', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({ models: SAMPLE_MODELS });
    render(<AgentChat runtime={fake.runtime} />);
    await ready();

    const select = await screen.findByLabelText('Model');
    expect(within(select).getByText('Foundry Agent').closest('optgroup')).toHaveAttribute('label', 'Cloud');
    expect(within(select).getByText('Qwen3-Coder 30B-A3B').closest('optgroup')).toHaveAttribute('label', 'Coding');

    // Vault tools starts On for Foundry and stays neutral (no cobalt accent fill).
    const vaultBtn = screen.getByRole('button', { name: 'Vault tools: On' });
    expect(vaultBtn).toHaveAttribute('aria-pressed', 'true');
    expect(vaultBtn.className).not.toMatch(/bg-accent/);

    // Switching to Foundation-Sec 8B applies defaultVault: false.
    await user.selectOptions(select, 'foundation-sec-8b');
    expect(screen.getByTestId('active-model-badge')).toHaveTextContent('Foundation-Sec 8B');
    const secVaultBtn = screen.getByRole('button', { name: 'Vault tools: Off' });
    expect(secVaultBtn).toHaveAttribute('aria-pressed', 'false');

    // Guardrail model hides Vault tools toggle completely.
    await user.selectOptions(select, 'qwen3guard-4b');
    expect(screen.queryByRole('button', { name: /Vault tools/ })).not.toBeInTheDocument();

    // Pick Qwen3-Coder, manually turn Vault tools Off, and send first turn.
    await user.selectOptions(select, 'qwen3-coder-30b');
    await user.click(screen.getByRole('button', { name: 'Vault tools: On' }));
    expect(screen.getByRole('button', { name: 'Vault tools: Off' })).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText(/^Message the agent/), 'Write a parser{Enter}');
    await waitFor(() =>
      expect(fake.runtime.createConversation).toHaveBeenCalledWith('Write a parser', {
        model: 'qwen3-coder-30b',
        vaultTools: false,
      }),
    );

    // Header badge and history subtitle reflect the local model immediately without waiting for refresh.
    expect(screen.getByTestId('active-model-badge')).toHaveTextContent('Qwen3-Coder 30B-A3B');
    const history = screen.getByLabelText('Conversations');
    expect(within(history).getByText('Qwen3-Coder 30B-A3B')).toBeInTheDocument();
  });

  it('blocks file attachments on local models via controls, file input, and drop', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({ models: SAMPLE_MODELS });
    const { container } = render(<AgentChat runtime={fake.runtime} />);
    await ready();

    // Upload a file on Foundry first, then switch to local: unsent chip is dropped.
    await user.upload(screen.getByLabelText('Upload files'), new File(['a'], 'draft.csv'));
    expect(await screen.findByRole('button', { name: 'Remove draft.csv' })).toBeInTheDocument();

    await user.selectOptions(await screen.findByLabelText('Model'), 'qwen3-coder-30b');
    expect(screen.queryByRole('button', { name: 'Remove draft.csv' })).not.toBeInTheDocument();

    const blockedLabel = "File attachments aren't supported on local models";
    const blockedButtons = screen.getAllByRole('button', { name: blockedLabel });
    expect(blockedButtons).toHaveLength(2);
    for (const btn of blockedButtons) expect(btn).toBeDisabled();

    const inspector = screen.getByLabelText('Inspector');
    await user.click(within(inspector).getByRole('tab', { name: /Files/ }));
    expect(within(inspector).getByRole('button', { name: 'Upload' })).toBeDisabled();
    expect(within(inspector).getByText('File attachments aren’t supported on local models.')).toBeInTheDocument();

    // Dropping a file on the app shell shows an error and never calls uploadFile.
    const dropFile = new File(['x'], 'blocked.pdf', { type: 'application/pdf' });
    fireEvent.drop(container.firstElementChild!, {
      dataTransfer: { files: [dropFile], types: ['Files'] },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'File attachments aren’t supported on local models.',
    );
    expect(fake.runtime.uploadFile).toHaveBeenCalledTimes(1);

    // Direct file-input change is also blocked.
    fireEvent.change(screen.getByLabelText('Upload files'), { target: { files: [dropFile] } });
    expect(fake.runtime.uploadFile).toHaveBeenCalledTimes(1);
  });

  it('uses the conv_local_ prefix fallback to block files even without model metadata', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({
      conversations: [{ id: 'conv_local_orphan', title: 'Orphan local chat', createdAt: Date.now() / 1000 }],
      threads: { conv_local_orphan: [] },
    });
    render(<AgentChat runtime={fake.runtime} />);
    await user.click(await screen.findByRole('button', { name: /Orphan local chat/ }));

    expect(screen.getByTestId('active-model-badge')).toHaveTextContent('Local model');
    expect(
      screen.getAllByRole('button', { name: "File attachments aren't supported on local models" }),
    ).toHaveLength(2);
  });

  it('shows active model and real tok/s in Trace for timed turns, and dashes for untimed turns', async () => {
    const user = userEvent.setup();
    const untimedThread: Turn[] = [
      { id: 'u1', role: 'user', time: '', text: 'Old local prompt', files: [], context: [] },
      {
        id: 'a1',
        role: 'agent',
        time: '',
        status: 'completed',
        reasoning: { text: '', live: false },
        tools: [],
        approvals: [],
        consents: [],
        text: 'Reloaded answer.',
        citations: [],
        usage: { input: 500, output: 200 },
      },
    ];
    const fake = createFakeRuntime({
      models: SAMPLE_MODELS,
      conversations: [
        {
          id: 'conv_local_old',
          title: 'Old local chat',
          createdAt: Date.now() / 1000,
          model: 'qwen3-coder-30b',
          backend: 'local',
          vaultTools: true,
        },
      ],
      threads: { conv_local_old: untimedThread },
    });
    render(<AgentChat runtime={fake.runtime} />);
    await ready();

    // Untimed reloaded turn: Speed must stay '—'.
    await user.click(await screen.findByRole('button', { name: /Old local chat/ }));
    const inspector = screen.getByLabelText('Inspector');
    await user.click(within(inspector).getByRole('tab', { name: /Trace/ }));
    expect(within(inspector).getByText('Qwen3-Coder 30B-A3B')).toBeInTheDocument();
    const speedLabel = within(inspector).getByText('Speed');
    expect(speedLabel.nextElementSibling).toHaveTextContent('—');

    // Timed live run: fakeRuntime advances clock.t by 0.5s per emit.
    await user.click(screen.getByRole('button', { name: /New chat/ }));
    await user.selectOptions(await screen.findByLabelText('Model'), 'qwen3-coder-30b');
    await user.type(screen.getByPlaceholderText(/^Message the agent/), 'Speed test{Enter}');
    await waitFor(() => expect(fake.runs.length).toBe(1));
    const run = fake.lastRun();
    await waitFor(() => expect(run.handlers).not.toBeNull());

    act(() => {
      run.emit({ type: 'run_started', responseId: 'resp_1', conversationId: run.convId });
      run.emit({ type: 'text_delta', itemId: 'm1', delta: 'Fast output.' }); // textStartedAt = t + 1.0
      run.emit({ type: 'usage', input: 400, output: 100 }); // t + 1.5
      run.finish(); // endedAt = t + 2.0 -> decode duration = 1.0s -> 100.0 tok/s
    });

    await waitFor(() => {
      const liveSpeed = within(inspector).getByText('Speed');
      expect(liveSpeed.nextElementSibling).toHaveTextContent('100.0 tok/s');
    });
    expect(within(inspector).getByText('Qwen3-Coder 30B-A3B')).toBeInTheDocument();
  });
});
