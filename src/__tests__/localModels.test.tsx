import type React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AgentChat } from '../features/agent-chat/AgentChat.tsx';
import type { ModelOption, ModelsResponse, UploadedFile } from '../features/agent-chat/runtime/api.ts';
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
        blocks: [{ type: 'text', text: 'Reloaded answer.' }],
        reasoning: { text: '', live: false },
        tools: [],
        approvals: [],
        consents: [],
        text: 'Reloaded answer.',
        citations: [],
        usage: { input: 500, output: 200 },
        rounds: [{ usage: { input: 500, output: 200 } }],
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type Fake = ReturnType<typeof createFakeRuntime>;
const [FOUNDRY, CODER, SEC] = SAMPLE_MODELS.models as [ModelOption, ModelOption, ModelOption];
const CLOUD_CHAT = { id: 'conv_cloud', title: 'Cloud chat', createdAt: Date.now() / 1000 };
const NO_MODELS_FILES = 'File attachments aren’t available because no models are available.';
const EMPTY_NOTICE = 'No local models available. Start the local model router and retry.';

/** Hold every upload open until the test settles it. */
function holdUploads(fake: Fake) {
  const pending: { name: string; done: ReturnType<typeof deferred<UploadedFile>> }[] = [];
  vi.mocked(fake.runtime.uploadFile).mockImplementation((file: File) => {
    const done = deferred<UploadedFile>();
    pending.push({ name: file.name, done });
    return done.promise;
  });
  return {
    succeed: (i = 0) =>
      act(async () => {
        const { name, done } = pending[i]!;
        done.resolve({ id: `file-${name}`, filename: name, bytes: 1 });
      }),
    fail: (i = 0) => act(async () => pending[i]!.done.reject(new Error('boom'))),
  };
}

const twoFiles = () => [new File(['a'], 'a.csv'), new File(['b'], 'b.csv')];
const chip = (name: string) => screen.queryByRole('button', { name: `Remove ${name}` });
/** A new runtime identity re-runs the bootstrap effect, which refreshes the model list. */
const refresh = (rerender: (ui: React.ReactElement) => void, fake: Fake) =>
  act(async () => rerender(<AgentChat runtime={{ ...fake.runtime }} />));

describe('uploads that outlive the chat they were added in', () => {
  it.each(['succeed', 'fail'] as const)(
    'discards a pending upload after a model switch and stops the batch (%s)',
    async (outcome) => {
      const user = userEvent.setup();
      const fake = createFakeRuntime({ models: SAMPLE_MODELS });
      const uploads = holdUploads(fake);
      render(<AgentChat runtime={fake.runtime} />);
      await ready();
      const select = await screen.findByLabelText('Model');

      await user.upload(screen.getByLabelText('Upload files'), twoFiles());
      await user.selectOptions(select, CODER.id);
      await uploads[outcome]();

      expect(chip('a.csv')).not.toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('File attachments aren’t supported on local models.');
      expect(fake.runtime.uploadFile).toHaveBeenCalledTimes(1);
      await user.click(screen.getByRole('button', { name: /New chat/ }));
      expect(screen.queryByText(/Uploading/)).not.toBeInTheDocument();
    },
  );

  it.each(['succeed', 'fail'] as const)(
    'discards a pending upload after a conversation switch and stops the batch (%s)',
    async (outcome) => {
      const user = userEvent.setup();
      const fake = createFakeRuntime({ models: SAMPLE_MODELS, conversations: [CLOUD_CHAT] });
      const uploads = holdUploads(fake);
      render(<AgentChat runtime={fake.runtime} />);
      await ready();

      await user.upload(screen.getByLabelText('Upload files'), twoFiles());
      await user.click(await screen.findByRole('button', { name: /Cloud chat/ }));
      await uploads[outcome]();

      expect(chip('a.csv')).not.toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('a.csv wasn’t attached because you switched chats.');
      expect(fake.runtime.uploadFile).toHaveBeenCalledTimes(1);
      await user.click(screen.getByRole('button', { name: /New chat/ }));
      expect(screen.queryByText(/Uploading/)).not.toBeInTheDocument();
    },
  );

  it.each([
    ['a local default model', { defaultModel: CODER.id, models: SAMPLE_MODELS.models }, /supported on local models/],
    ['an empty model list', { defaultModel: '', models: [] }, /no models are available/],
  ])('discards an upload started before models loaded with %s', async (_name, response, message) => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({ models: SAMPLE_MODELS });
    const models = deferred<ModelsResponse>();
    vi.mocked(fake.runtime.listModels!).mockReturnValue(models.promise);
    const uploads = holdUploads(fake);
    render(<AgentChat runtime={fake.runtime} />);
    await ready();

    await user.upload(screen.getByLabelText('Upload files'), twoFiles());
    await act(async () => models.resolve(response));
    await uploads.succeed();

    expect(chip('a.csv')).not.toBeInTheDocument();
    expect(screen.getByText(message, { selector: 'span.break-words' })).toBeInTheDocument();
    expect(fake.runtime.uploadFile).toHaveBeenCalledTimes(1);
  });

  it('keeps an upload pending across a send and the new conversation gaining its id', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({ models: SAMPLE_MODELS });
    const uploads = holdUploads(fake);
    render(<AgentChat runtime={fake.runtime} />);
    await ready();

    await user.upload(screen.getByLabelText('Upload files'), twoFiles());
    await user.type(screen.getByPlaceholderText(/^Message the agent/), 'Go{Enter}');
    await waitFor(() => expect(fake.runs.length).toBe(1));
    await uploads.succeed(0);
    await uploads.succeed(1);

    expect(chip('a.csv')).toBeInTheDocument();
    expect(chip('b.csv')).toBeInTheDocument();
    expect(screen.queryByText(/Uploading/)).not.toBeInTheDocument();
  });
});

describe('model list refresh', () => {
  it('shows a load error with Retry and recovers', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({ models: new Error('boom') });
    render(<AgentChat runtime={fake.runtime} />);
    await ready();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Couldn’t load models: boom');
    vi.mocked(fake.runtime.listModels!).mockResolvedValueOnce(SAMPLE_MODELS);
    await user.click(within(alert).getByRole('button', { name: 'Retry' }));

    expect(await screen.findByLabelText('Model')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows no notice when the backend has no models endpoint', async () => {
    const fake = createFakeRuntime({ models: null });
    render(<AgentChat runtime={fake.runtime} />);
    await ready();

    await waitFor(() => expect(fake.runtime.listModels).toHaveBeenCalled());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Attach file' })).toBeEnabled();
  });

  it.each(['resolves', 'rejects'] as const)('ignores an out-of-order response that %s', async (outcome) => {
    const fake = createFakeRuntime({ models: SAMPLE_MODELS });
    const first = deferred<ModelsResponse>();
    vi.mocked(fake.runtime.listModels!).mockReturnValueOnce(first.promise);
    const { rerender } = render(<AgentChat runtime={fake.runtime} />);
    await ready();
    await refresh(rerender, fake);
    expect(screen.getByLabelText('Model')).toBeInTheDocument();

    await act(async () => {
      if (outcome === 'resolves') first.resolve({ defaultModel: '', models: [] });
      else first.reject(new Error('late'));
    });

    expect(screen.getByLabelText('Model')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('falls back with the vault default when the selected model disappears', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({ models: SAMPLE_MODELS });
    const { rerender } = render(<AgentChat runtime={fake.runtime} />);
    await ready();
    await user.selectOptions(await screen.findByLabelText('Model'), SEC.id);

    vi.mocked(fake.runtime.listModels!).mockResolvedValueOnce({ defaultModel: CODER.id, models: [FOUNDRY, CODER] });
    await refresh(rerender, fake);
    expect(screen.getByTestId('active-model-badge')).toHaveTextContent(CODER.label);
    expect(screen.getByRole('button', { name: 'Vault tools: On' })).toBeInTheDocument();

    // The fallback wasn't the user's pick, so the server default is followed again.
    await refresh(rerender, fake);
    expect(screen.getByTestId('active-model-badge')).toHaveTextContent(FOUNDRY.label);
  });

  it('keeps a manual vault toggle when the selected model survives', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({ models: SAMPLE_MODELS });
    const { rerender } = render(<AgentChat runtime={fake.runtime} />);
    await ready();
    await user.click(await screen.findByRole('button', { name: 'Vault tools: On' }));

    await refresh(rerender, fake);
    expect(screen.getByRole('button', { name: 'Vault tools: Off' })).toBeInTheDocument();
  });

  it.each([
    ['clears unsent chips on a new chat', false],
    ['keeps an open conversation’s chips', true],
  ])('when it newly selects a model without file support, %s', async (_name, inConversation) => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({ models: SAMPLE_MODELS, conversations: [CLOUD_CHAT] });
    const { rerender } = render(<AgentChat runtime={fake.runtime} />);
    await ready();
    if (inConversation) await user.click(await screen.findByRole('button', { name: /Cloud chat/ }));
    await user.upload(screen.getByLabelText('Upload files'), new File(['a'], 'a.csv'));
    expect(chip('a.csv')).toBeInTheDocument();

    vi.mocked(fake.runtime.listModels!).mockResolvedValueOnce({ ...SAMPLE_MODELS, defaultModel: CODER.id });
    await refresh(rerender, fake);
    if (inConversation) expect(chip('a.csv')).toBeInTheDocument();
    else expect(chip('a.csv')).not.toBeInTheDocument();
  });
});

describe('empty model list', () => {
  it('disables attaching on new chats only', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({ models: { defaultModel: '', models: [] }, conversations: [CLOUD_CHAT] });
    const { container } = render(<AgentChat runtime={fake.runtime} />);
    await ready();
    await screen.findByText(EMPTY_NOTICE);

    const blocked = screen.getAllByRole('button', { name: "File attachments aren't available: no models" });
    expect(blocked).toHaveLength(2);
    for (const btn of blocked) expect(btn).toBeDisabled();
    const inspector = screen.getByLabelText('Inspector');
    await user.click(within(inspector).getByRole('tab', { name: /Files/ }));
    expect(within(inspector).getByRole('button', { name: 'Upload' })).toBeDisabled();
    expect(within(inspector).getByText(NO_MODELS_FILES)).toBeInTheDocument();
    expect(within(inspector).queryByText(/Switch to a model/)).not.toBeInTheDocument();

    fireEvent.drop(container.firstElementChild!, {
      dataTransfer: { files: [new File(['x'], 'x.pdf')], types: ['Files'] },
    });
    expect(screen.getByText(NO_MODELS_FILES, { selector: 'span.break-words' })).toBeInTheDocument();
    expect(fake.runtime.uploadFile).not.toHaveBeenCalled();

    await user.click(await screen.findByRole('button', { name: /Cloud chat/ }));
    expect(screen.getByRole('button', { name: 'Attach file' })).toBeEnabled();
  });

  it('stays disabled after a failed Retry', async () => {
    const user = userEvent.setup();
    const fake = createFakeRuntime({ models: { defaultModel: '', models: [] } });
    render(<AgentChat runtime={fake.runtime} />);
    await ready();
    const empty = await screen.findByRole('alert');

    vi.mocked(fake.runtime.listModels!).mockRejectedValueOnce(new Error('boom'));
    await user.click(within(empty).getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText(/Couldn’t load models: boom/)).toBeInTheDocument();
    expect(screen.queryByText(EMPTY_NOTICE)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Attach file' })).not.toBeInTheDocument();
  });
});
