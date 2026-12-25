import React from 'react';
import { CommandMenu } from '../../components/chat/CommandMenu.tsx';
import { optionId } from '../../components/chat/menuIds.ts';
import { Composer } from '../../components/chat/Composer.tsx';
import { useNarrow } from '../../components/chat/ledgerHooks.ts';
import { UserMessage, type ContextRef } from '../../components/chat/UserMessage.tsx';
import { Button } from '../../components/core/Button.tsx';
import { Icon } from '../../components/core/Icon.tsx';
import { IconButton } from '../../components/core/IconButton.tsx';
import { Breadcrumb, PaneHeader } from '../../components/panes/PaneHeader.tsx';
import { AgentTurnView } from './AgentTurnView.tsx';
import { starterPrompts } from './starters.ts';
import type { AgentInfo, ModelCategory, ModelOption } from './runtime/api.ts';
import type { PopoverMenuItem, PopoverMode } from './state/useAgentChat.ts';
import { isActive, type AgentTurn, type LayoutMode, type QueueItem, type Turn } from './types.ts';

const CATEGORY_ORDER: ModelCategory[] = [
  'cloud',
  'coding',
  'cybersec',
  'guardrail',
  'reasoning',
  'abliterated',
  'local',
];

const CATEGORY_LABELS: Record<ModelCategory, string> = {
  cloud: 'Cloud',
  coding: 'Coding',
  cybersec: 'Cybersecurity',
  guardrail: 'Guardrail',
  reasoning: 'Reasoning',
  abliterated: 'Abliterated',
  local: 'Local',
};

function modelIcon(model: ModelOption): string {
  if (model.backend === 'foundry' || model.category === 'cloud') return 'cloud';
  if (model.category === 'cybersec' || model.category === 'guardrail') return 'shield';
  return 'cpu';
}

function groupModels(models: ModelOption[]): { category: ModelCategory; label: string; items: ModelOption[] }[] {
  const map = new Map<ModelCategory, ModelOption[]>();
  for (const m of models) {
    const list = map.get(m.category);
    if (list) list.push(m);
    else map.set(m.category, [m]);
  }
  return CATEGORY_ORDER.filter((c) => map.has(c)).map((c) => ({
    category: c,
    label: CATEGORY_LABELS[c],
    items: map.get(c)!,
  }));
}

const LAYOUT_OPTIONS: { value: LayoutMode; label: string; hint: string }[] = [
  { value: 'chat', label: 'Chat', hint: 'Conversation only' },
  { value: 'split', label: 'Split', hint: 'Conversation with the side panel' },
  { value: 'artifact', label: 'Artifact', hint: 'Give the side panel most of the width' },
];

const MENU_ID = 'composer-menu';

export interface ThreadPaneProps {
  /** Keeps the pane mounted but out of the layout, accessibility tree and tab order. */
  hidden?: boolean;
  agent: AgentInfo | null;
  agentError: string | null;
  models: ModelOption[];
  modelsEmpty: boolean;
  /** Last /models failure; the previous model list stays in use. */
  modelsError: string | null;
  /** Attaching is blocked because there are no models at all. */
  noModels: boolean;
  onRetryModels: () => void;
  selectedModel: string | null;
  onSelectModel: (id: string) => void;
  vaultTools: boolean;
  onToggleVaultTools: () => void;
  activeModelOption: ModelOption | null;
  canAttachFiles: boolean;
  layout: LayoutMode;
  onLayoutChange: (layout: LayoutMode) => void;
  histOpen: boolean;
  inspOpen: boolean;
  onShowHist: () => void;
  onToggleInsp: () => void;
  breadcrumbParent: string;
  title: string;
  running: boolean;
  turns: Turn[];
  /** Identity of the thread on screen (conversation id, null for a new chat). */
  threadKey: string | null;
  threadLoading: boolean;
  threadError: string | null;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  /** Reader is parked at the bottom of the thread (drives the "Jump to latest" button). */
  atBottom: boolean;
  onJumpToLatest: () => void;
  /** Called once on mount to restore the scroll position (the pane unmounts in fullscreen inspector). */
  onThreadMount?: () => void;
  /** Narrow viewport (<900px): the layout switcher is hidden and the panel toggle takes its place. */
  compact: boolean;
  taRef: React.RefObject<HTMLTextAreaElement | null>;
  draft: string;
  onDraftChange: (val: string) => void;
  onComposerKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onSend: () => void;
  onStop: () => void;
  chips: ContextRef[];
  onRemoveChip: (c: ContextRef) => void;
  uploading: number;
  uploadError: string | null;
  queue: QueueItem[];
  onRemoveQueued: (index: number) => void;
  onRunQueued: (index: number) => void;
  popMode: PopoverMode;
  onClosePop: () => void;
  menuItems: PopoverMenuItem[];
  activeMenuIndex: number;
  onAttach: () => void;
  onMention: () => void;
  openKeys: Record<string, boolean>;
  onToggleOpenKey: (key: string, next?: boolean) => void;
  onOpenArtifact: (turnId: string) => void;
  onOpenTrace: (turnId: string, toolId: string) => void;
  onApprove: (turnId: string, approvalId: string, approve: boolean) => void;
  copiedTurnId: string | null;
  onCopyTurn: (turn: AgentTurn) => void;
  feedback: Record<string, 'up' | 'down' | null>;
  onToggleFeedback: (turnId: string, dir: 'up' | 'down') => void;
  onRetryTurn: (turnIndex: number) => void;
  /** Empty-state starter chosen: fill the composer (does not send). */
  onStarter: (text: string) => void;
}

function Notice({ children, tone = 'error' }: { children: React.ReactNode; tone?: 'error' | 'info' }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={[
        'flex items-start gap-2 rounded-lg border bg-surface-raised px-3 py-[10px] text-ui text-fg-2',
        tone === 'error' ? 'border-loss' : 'border-border',
      ].join(' ')}
    >
      <Icon
        name={tone === 'error' ? 'triangle-alert' : 'loader-circle'}
        size={14}
        spin={tone === 'info'}
        // Errors are --loss; the accent is reserved for primary action and live state.
        color={tone === 'error' ? 'var(--loss)' : 'var(--accent)'}
        style={{ marginTop: 2 }}
      />
      <span className="min-w-0 break-words">{children}</span>
    </div>
  );
}

export function ThreadPane({
  hidden = false,
  agent,
  agentError,
  models,
  modelsEmpty,
  modelsError,
  noModels,
  onRetryModels,
  selectedModel,
  onSelectModel,
  vaultTools,
  onToggleVaultTools,
  activeModelOption,
  canAttachFiles,
  layout,
  onLayoutChange,
  histOpen,
  inspOpen,
  onShowHist,
  onToggleInsp,
  breadcrumbParent,
  title,
  running,
  turns,
  threadKey,
  threadLoading,
  threadError,
  scrollRef,
  onScroll,
  atBottom,
  onJumpToLatest,
  onThreadMount,
  compact,
  taRef,
  draft,
  onDraftChange,
  onComposerKeyDown,
  onSend,
  onStop,
  chips,
  onRemoveChip,
  uploading,
  uploadError,
  queue,
  onRemoveQueued,
  onRunQueued,
  popMode,
  onClosePop,
  menuItems,
  activeMenuIndex,
  onAttach,
  onMention,
  openKeys,
  onToggleOpenKey,
  onOpenArtifact,
  onOpenTrace,
  onApprove,
  copiedTurnId,
  onCopyTurn,
  feedback,
  onToggleFeedback,
  onRetryTurn,
  onStarter,
}: ThreadPaneProps) {
  const squeezed = layout === 'artifact' && inspOpen;
  const threadMax = !inspOpen ? 'var(--thread-max)' : '100%';
  // The turn content column; its width decides whether the ledger gutter or the inline line is used.
  const threadRef = React.useRef<HTMLDivElement | null>(null);
  const narrowThread = useNarrow(threadRef, 640);
  const threadPad = squeezed ? 'var(--space-5)' : 'var(--space-7)';
  const agentName = agent?.name ?? 'Agent';
  const starters = React.useMemo(() => starterPrompts(agent), [agent]);
  const modelGroups = React.useMemo(() => groupModels(models), [models]);
  const isNewChat = threadKey === null;
  const showModelPicker = isNewChat && models.length > 1;
  const selectedModelOption = isNewChat ? activeModelOption : null;
  // Single-model local mode hides the redundant picker while keeping its Vault tools toggle.
  const showVaultToggle =
    isNewChat &&
    Boolean(selectedModelOption?.supportsVault) &&
    (models.length > 1 || selectedModelOption?.backend === 'local');
  const emptyModelLabel =
    selectedModelOption?.backend === 'local' ? selectedModelOption.label : agent?.model;
  const emptyTools =
    selectedModelOption?.backend === 'local' && !vaultTools
      ? []
      : (agent?.tools.map((t) => t.label) ?? []);

  // Screen-reader status: announce the run starting and finishing, never individual tokens.
  // Keyed on the latest agent turn's identity within one thread, not on `running`: switching
  // between a busy and an idle conversation flips `running` without any run starting or ending.
  // `n` re-keys the live-region node so a repeated message (two runs starting back to back
  // in different threads) is a DOM change, and assistive tech announces it again.
  // Mount-only on purpose: later renders are handled by the hook's own scroll effect.
  const mountCb = React.useRef(onThreadMount);
  React.useEffect(() => mountCb.current?.(), []);

  const [announcement, setAnnouncement] = React.useState({ text: '', n: 0 });
  const announce = React.useCallback(
    (text: string) => setAnnouncement((a) => ({ text, n: a.n + 1 })),
    [],
  );
  const lastAgent = React.useMemo(
    () => [...turns].reverse().find((t): t is AgentTurn => t.role === 'agent'),
    [turns],
  );
  const lastId = lastAgent?.id;
  const lastLive = lastAgent ? isActive(lastAgent) : false;
  const seen = React.useRef<{ thread: string | null; id?: string; live: boolean }>({ thread: threadKey, live: false });
  React.useEffect(() => {
    const prev = seen.current;
    seen.current = { thread: threadKey, id: lastId, live: lastLive };
    if (prev.thread !== threadKey) return; // a different conversation: just re-baseline
    if (lastId !== prev.id && lastLive) announce('Response started');
    else if (lastId === prev.id && prev.live && !lastLive) announce('Response finished');
  }, [threadKey, lastId, lastLive, announce]);

  // Radiogroup keyboard model: arrows move selection (and focus) between options.
  const onLayoutKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const i = LAYOUT_OPTIONS.findIndex((o) => o.value === layout);
    const next = LAYOUT_OPTIONS[(i + dir + LAYOUT_OPTIONS.length) % LAYOUT_OPTIONS.length]!;
    onLayoutChange(next.value);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-layout-option="${next.value}"]`)?.focus();
  };

  return (
    <main
      hidden={hidden}
      className="col-start-3 row-start-1 flex flex-col min-w-0 min-h-0 bg-surface-app"
    >
      <div aria-live="polite" role="status" className="sr-only">
        <span key={announcement.n}>{announcement.text}</span>
      </div>
      <PaneHeader
        actions={
          <>
            {!compact && (
            <div
              role="radiogroup"
              aria-label="Workspace layout"
              onKeyDown={onLayoutKeyDown}
              // h-8 matches IconButton's default 32px so the header row lines up.
              className="flex h-8 gap-[1px] bg-border border border-border rounded-md overflow-hidden"
            >
              {LAYOUT_OPTIONS.map((opt) => {
                const active = opt.value === layout;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-layout-option={opt.value}
                    // Native tooltip, same mechanism as IconButton.
                    title={opt.hint}
                    // Roving tabindex: one tab stop for the group, arrows move within it.
                    tabIndex={active ? 0 : -1}
                    onClick={() => onLayoutChange(opt.value)}
                    className={[
                      'focus-inset h-full px-[10px] border-0 font-sans text-meta font-semibold cursor-pointer transition-colors duration-(--dur-fast)',
                      // Selected is a neutral raised surface (same as IconButton active); the accent is not for selection.
                      active
                        ? 'bg-surface-active text-fg-1'
                        : 'bg-surface-pane text-fg-3 hover:bg-surface-hover hover:text-fg-1',
                    ].join(' ')}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            )}

            {/* The switcher owns the panel on wide layouts; compact has no switcher, so keep the toggle. */}
            {compact && (
              <IconButton
                icon="panel-right"
                label={inspOpen ? 'Hide panel' : 'Show panel'}
                active={inspOpen}
                onClick={onToggleInsp}
              />
            )}
          </>
        }
      >
        {!histOpen && (
          <IconButton icon="panel-left-open" label="Show chats" onClick={onShowHist} />
        )}
        <Breadcrumb parent={breadcrumbParent} title={title} />
        {activeModelOption && (
          <span
            data-testid="active-model-badge"
            className="inline-flex items-center gap-[6px] h-6 px-2 rounded-sm bg-surface-raised border border-border text-meta text-fg-2 whitespace-nowrap flex-none"
          >
            <Icon name={modelIcon(activeModelOption)} size={12} color="var(--text-muted)" />
            <span>{activeModelOption.label}</span>
          </span>
        )}
        {running && (
          <span className="inline-flex items-center gap-[6px] rounded-sm h-6 px-2 bg-surface-hover text-fg-3 text-meta whitespace-nowrap">
            <Icon name="loader-circle" size={12} spin color="var(--accent)" />
            <span>Working</span>
          </span>
        )}
      </PaneHeader>

      {/* overflow-anchor: none stops the browser's own scroll anchoring from fighting the
          sticky-scroll logic in useAgentChat while content streams in. */}
      <div
        ref={scrollRef}
        data-testid="thread-scroll"
        onScroll={onScroll}
        style={{ overflowAnchor: 'none' }}
        className="flex-1 min-h-0 overflow-auto"
      >
        <div
          ref={threadRef}
          style={{ maxWidth: threadMax, padding: `var(--space-7) ${threadPad}` }}
          className="mx-auto flex flex-col gap-8"
        >
          {agentError && (
            <Notice>Can’t reach the agent backend: {agentError}</Notice>
          )}
          {threadError && <Notice>Couldn’t load this conversation: {threadError}</Notice>}
          {threadLoading && <Notice tone="info">Loading conversation…</Notice>}

          {turns.length === 0 && !threadLoading && !threadError && (
            <div className="pt-14 flex flex-col gap-6">
              <div className="flex flex-col gap-[10px]">
                <h1 className="m-0 text-display leading-[1.1] font-extrabold tracking-[-0.02em] text-fg-1">
                  {agent ? agent.name : 'Connecting…'}
                </h1>
                {agent?.description && (
                  <p className="m-0 max-w-[560px] text-body leading-[1.6] text-fg-4 [text-wrap:pretty]">
                    {agent.description}
                  </p>
                )}
              </div>

              {/* A load error replaces the empty notice; an unreachable backend already has its own. */}
              {isNewChat && (modelsEmpty || (modelsError && !agentError)) && (
                <Notice>
                  <span className="flex flex-wrap items-center gap-2">
                    <span>
                      {modelsError && !agentError
                        ? `Couldn’t load models: ${modelsError}`
                        : 'No local models available. Start the local model router and retry.'}
                    </span>
                    <Button variant="link" size="sm" onClick={onRetryModels}>
                      Retry
                    </Button>
                  </span>
                </Notice>
              )}

              {(showModelPicker || showVaultToggle) && (
                <div className="flex flex-wrap items-center gap-3">
                  {showModelPicker && (
                    <div className="inline-flex items-center gap-2">
                      <label htmlFor="model-select" className="text-meta font-semibold text-text-label">
                        Model
                      </label>
                      <div className="relative inline-flex items-center">
                        <select
                          id="model-select"
                          aria-label="Model"
                          value={selectedModel ?? models[0]?.id ?? ''}
                          onChange={(e) => onSelectModel(e.target.value)}
                          className="focus-inset h-8 rounded-md border border-border bg-surface-raised pl-3 pr-8 text-ui text-fg-1 font-sans appearance-none cursor-pointer hover:border-border-hover transition-colors duration-(--dur-fast)"
                        >
                          {modelGroups.map((g) => (
                            <optgroup key={g.category} label={g.label}>
                              {g.items.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.label}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                        <span className="pointer-events-none absolute right-2 inline-flex items-center text-text-muted">
                          <Icon name="chevron-down" size={14} />
                        </span>
                      </div>
                    </div>
                  )}

                  {showVaultToggle && (
                    <button
                      type="button"
                      aria-pressed={vaultTools}
                      onClick={onToggleVaultTools}
                      className={[
                        'focus-inset inline-flex items-center gap-[6px] h-8 px-3 rounded-md border font-sans text-ui cursor-pointer transition-colors duration-(--dur-fast)',
                        vaultTools
                          ? 'bg-surface-active border-border-hover text-fg-1 font-semibold'
                          : 'bg-surface-pane border-border text-fg-3 hover:bg-surface-hover hover:text-fg-1',
                      ].join(' ')}
                    >
                      <Icon name="book-open" size={14} />
                      <span>Vault tools: {vaultTools ? 'On' : 'Off'}</span>
                    </button>
                  )}
                </div>
              )}

              {/* Starters are generated from the agent's real tools. They only fill the composer;
                  the user reads and sends. */}
              {agent && starters.length > 0 && emptyTools.length > 0 && (
                // Stems sit on a hairline rule, the same device as the run ledger, so they read
                // as entries you can pick rather than loose sentences.
                <ul className="m-0 p-0 list-none flex flex-col items-stretch border-l border-rule max-w-[420px]">
                  {starters.map((text) => (
                    <li key={text}>
                      <button
                        type="button"
                        onClick={() => onStarter(text)}
                        className="focus-inset w-full -ml-px border-0 border-l border-transparent hover:border-fg-5 bg-transparent hover:bg-surface-hover pl-4 pr-3 py-2 text-ui text-fg-2 hover:text-fg-1 font-sans text-left cursor-pointer transition-colors duration-(--dur-fast)"
                      >
                        {text.trimEnd()}…
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {(emptyModelLabel || emptyTools.length > 0) && (
                <p className="m-0 text-meta text-text-muted">
                  {[emptyModelLabel, ...emptyTools].filter(Boolean).join(', ')}
                </p>
              )}
            </div>
          )}

          {turns.map((turn, turnIndex) => {
            if (turn.role === 'user') {
              return (
                // Right-aligned so each exchange has a visible start when scanning back; the agent
                // turn keeps the full column for tables/tools. Side conveys the speaker, so no
                // visual header — the aria-label keeps it for screen readers.
                <article
                  key={turn.id}
                  aria-label="You"
                  className="flex flex-col items-end gap-[6px] pl-[15%]"
                >
                  <UserMessage context={turn.context}>{turn.text}</UserMessage>
                  {turn.time && (
                    <span className="text-meta tabular-nums text-text-label">{turn.time}</span>
                  )}
                </article>
              );
            }

            return (
              <AgentTurnView
                key={turn.id}
                turn={turn}
                turnIndex={turnIndex}
                agentName={agentName}
                narrow={narrowThread}
                openKeys={openKeys}
                onToggleOpenKey={onToggleOpenKey}
                onOpenTrace={onOpenTrace}
                onApprove={onApprove}
                isCopied={copiedTurnId === turn.id}
                onCopyTurn={onCopyTurn}
                feedback={feedback[turn.id]}
                onToggleFeedback={onToggleFeedback}
                onRetryTurn={onRetryTurn}
                onOpenArtifact={onOpenArtifact}
              />
            );
          })}
        </div>
      </div>

      <div
        style={{ paddingLeft: threadPad, paddingRight: threadPad }}
        className="relative flex-none pb-3"
      >
        {/* Shown whenever the reader is above the latest content, not only mid-run: a stream
            can finish while they're still reading further up. */}
        {!atBottom && (
          <button
            type="button"
            onClick={onJumpToLatest}
            className="absolute left-1/2 -translate-x-1/2 bottom-full mb-2 z-[4] inline-flex items-center gap-[6px] h-8 px-3 rounded-full border border-border-hover bg-surface-raised text-fg-1 font-sans text-ui font-semibold cursor-pointer shadow-popover hover:bg-surface-active transition-colors duration-(--dur-fast)"
          >
            <Icon name="arrow-down" size={14} />
            Jump to latest
          </button>
        )}
        <div style={{ maxWidth: threadMax }} className="mx-auto flex flex-col gap-2">
          {(uploading > 0 || uploadError) && (
            <Notice tone={uploadError ? 'error' : 'info'}>
              {uploadError ?? `Uploading ${uploading} file${uploading > 1 ? 's' : ''}…`}
            </Notice>
          )}
          <Composer
            value={draft}
            onChange={onDraftChange}
            onSubmit={onSend}
            onKeyDown={onComposerKeyDown}
            onBlur={onClosePop}
            textareaRef={taRef}
            menuId={MENU_ID}
            activeOptionId={optionId(MENU_ID, activeMenuIndex)}
            running={running}
            onStop={onStop}
            context={chips}
            onRemoveContext={onRemoveChip}
            queue={queue.map((q) => q.text)}
            onRemoveQueued={onRemoveQueued}
            onRunQueued={onRunQueued}
            onAttach={onAttach}
            onMention={onMention}
            canAttach={canAttachFiles}
            noModels={noModels}
            disclaimer={`${agentName} can make mistakes. Verify important information.`}
            menu={
              popMode && menuItems.length > 0 ? (
                <CommandMenu
                  id={MENU_ID}
                  title="Add context"
                  items={menuItems}
                  activeIndex={activeMenuIndex}
                  onPick={(picked) => {
                    const match = menuItems.find((m) => m.name === picked.name);
                    match?.onSelect();
                  }}
                />
              ) : undefined
            }
          />
        </div>
      </div>
    </main>
  );
}
