import type React from 'react';
import { ApprovalRequest, ConsentRequest } from '../../components/chat/ApprovalRequest.tsx';
import { formatValue } from '../../components/chat/formatValue.ts';
import { CommandMenu } from '../../components/chat/CommandMenu.tsx';
import { Composer } from '../../components/chat/Composer.tsx';
import { hostOf, isObsidianOpenUri } from '../../components/chat/links.ts';
import { Markdown } from '../../components/chat/Markdown.tsx';
import { MessageHeader } from '../../components/chat/MessageHeader.tsx';
import { ThinkingBlock } from '../../components/chat/ThinkingBlock.tsx';
import { ToolCallGroup, type ToolCall } from '../../components/chat/ToolCallGroup.tsx';
import { UserMessage, type ContextRef } from '../../components/chat/UserMessage.tsx';
import { Button } from '../../components/core/Button.tsx';
import { Icon } from '../../components/core/Icon.tsx';
import { IconButton } from '../../components/core/IconButton.tsx';
import { Breadcrumb, PaneHeader } from '../../components/panes/PaneHeader.tsx';
import type { AgentInfo } from './runtime/api.ts';
import type { PopoverMenuItem, PopoverMode } from './state/useAgentChat.ts';
import type { AgentTurn, LayoutMode, QueueItem, ToolRecord, Turn } from './types.ts';

const LAYOUT_OPTIONS: { value: LayoutMode; label: string }[] = [
  { value: 'chat-first', label: 'Chat' },
  { value: 'artifact-first', label: 'Artifact' },
  { value: 'focus', label: 'Focus' },
];

const secs = (a?: number, b?: number): number | undefined =>
  a != null && b != null && b >= a ? b - a : undefined;

const fmtSecs = (s: number): string => `${s < 10 ? s.toFixed(1) : Math.round(s)}s`;

/** Foundry tool record -> design-system ToolCall row. */
function toToolCall(t: ToolRecord): ToolCall {
  const d = secs(t.startedAt, t.endedAt);
  return {
    id: t.id,
    name: t.name,
    // MCP rows show the server label; everything else shows what kind of tool it was.
    target: t.server ?? t.kind,
    status: t.status,
    duration: d != null ? fmtSecs(d) : undefined,
    input: formatValue(t.args) || undefined,
    output: formatValue(t.output) || undefined,
    error: t.error,
  };
}

function turnMeta(turn: AgentTurn): string | undefined {
  const parts: string[] = [];
  const d = secs(turn.startedAt, turn.endedAt);
  if (d != null) parts.push(fmtSecs(d));
  if (turn.usage) parts.push(`${(turn.usage.input + turn.usage.output).toLocaleString()} tokens`);
  return parts.length ? parts.join(' · ') : undefined;
}

export interface ThreadPaneProps {
  agent: AgentInfo | null;
  agentError: string | null;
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
  threadLoading: boolean;
  threadError: string | null;
  scrollRef: React.RefObject<HTMLDivElement | null>;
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
}

function Notice({ children, tone = 'error' }: { children: React.ReactNode; tone?: 'error' | 'info' }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className="flex items-start gap-2 rounded-lg border border-border bg-surface-raised px-3 py-[10px] text-[13px] text-fg-2"
    >
      <Icon
        name={tone === 'error' ? 'triangle-alert' : 'loader-circle'}
        size={14}
        spin={tone === 'info'}
        color="var(--accent)"
        style={{ marginTop: 2 }}
      />
      <span className="min-w-0 break-words">{children}</span>
    </div>
  );
}

export function ThreadPane({
  agent,
  agentError,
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
  threadLoading,
  threadError,
  scrollRef,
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
}: ThreadPaneProps) {
  const narrow = layout === 'artifact-first' && inspOpen;
  const threadMax = layout === 'focus' || !inspOpen ? '780px' : '100%';
  const threadPad = narrow ? '20px' : '28px';
  const agentName = agent?.name ?? 'Agent';

  return (
    <main className="col-start-3 row-start-1 flex flex-col min-w-0 min-h-0 bg-surface-app">
      <PaneHeader
        actions={
          <>
            <div
              role="tablist"
              aria-label="Workspace layout"
              className="flex gap-[1px] bg-border border border-border rounded-md overflow-hidden"
            >
              {LAYOUT_OPTIONS.map((opt) => {
                const active = opt.value === layout;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onLayoutChange(opt.value)}
                    className={[
                      'h-[26px] px-[7px] border-0 font-sans text-[11.5px] font-semibold cursor-pointer transition-colors duration-150',
                      active
                        ? 'bg-accent text-text-on-accent'
                        : 'bg-surface-pane text-fg-3 hover:bg-surface-hover hover:text-fg-1',
                    ].join(' ')}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <IconButton
              icon="panel-right"
              label={inspOpen ? 'Hide panel' : 'Show panel'}
              active={inspOpen}
              onClick={onToggleInsp}
            />
          </>
        }
      >
        {!histOpen && (
          <IconButton icon="panel-left-open" label="Show chats" onClick={onShowHist} />
        )}
        <Breadcrumb parent={breadcrumbParent} title={title} />
        {running && (
          <span className="inline-flex items-center gap-[6px] rounded-sm h-6 px-2 bg-surface-hover text-fg-3 text-[12px] whitespace-nowrap">
            <Icon name="loader-circle" size={12} spin color="var(--accent)" />
            <span>Working</span>
          </span>
        )}
      </PaneHeader>

      <div ref={scrollRef} className="flex-1 min-h-0 overflow-auto">
        <div
          style={{ maxWidth: threadMax, padding: `28px ${threadPad}` }}
          className="mx-auto flex flex-col gap-8"
        >
          {agentError && (
            <Notice>Can’t reach the agent backend: {agentError}</Notice>
          )}
          {threadError && <Notice>Couldn’t load this conversation: {threadError}</Notice>}
          {threadLoading && <Notice tone="info">Loading conversation…</Notice>}

          {turns.length === 0 && !threadLoading && !threadError && (
            <div className="pt-14 flex flex-col gap-5">
              <div className="flex flex-col gap-[10px]">
                <h1 className="m-0 text-[32px] leading-[1.1] font-extrabold tracking-[-0.02em] text-fg-1">
                  {agent ? agent.name : 'Connecting…'}
                </h1>
                {agent?.description && (
                  <p className="m-0 max-w-[560px] text-body leading-[1.6] text-fg-4 [text-wrap:pretty]">
                    {agent.description}
                  </p>
                )}
              </div>

              {agent && (agent.model || agent.tools.length > 0) && (
                <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-text-muted">
                  {agent.model && (
                    <>
                      <Icon name="brain" size={14} />
                      <span className="font-mono">{agent.model}</span>
                    </>
                  )}
                  {agent.tools.map((t, i) => (
                    <span key={`${t.type}:${t.label}:${i}`} className="inline-flex items-center gap-1">
                      <span className="text-border-hover">·</span>
                      <Icon name="wrench" size={12} />
                      <span>{t.label}</span>
                    </span>
                  ))}
                </div>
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
                    <span className="text-[11.5px] tabular-nums text-text-label">{turn.time}</span>
                  )}
                </article>
              );
            }

            const thKey = `th:${turn.id}`;
            const live = turn.status === 'streaming' || turn.status === 'awaiting_approval';
            const finished = !live;
            const fbState = feedback[turn.id];
            const isCopied = copiedTurnId === turn.id;
            const reasoningSecs = secs(turn.reasoning.startedAt, turn.reasoning.endedAt);
            const meta = turnMeta(turn);

            return (
              <article key={turn.id} className="flex flex-col gap-[10px]">
                <MessageHeader role="agent" name={agentName} time={turn.time} />

                <div className="flex flex-col gap-[14px]">
                  {/* Reasoning summaries are optional upstream; render only if any arrived. */}
                  {turn.reasoning.text && (
                    <ThinkingBlock
                      live={turn.reasoning.live}
                      duration={reasoningSecs != null ? fmtSecs(reasoningSecs) : undefined}
                      open={openKeys[thKey] ?? turn.reasoning.live}
                      onToggle={(next) => onToggleOpenKey(thKey, next)}
                    >
                      {/* Summaries arrive as markdown (bold headings per step). Same safe renderer as
                          the answer; descendant overrides keep it in the muted thinking tone. */}
                      <div className="[&_p]:text-[13.5px] [&_p]:text-text-muted [&_li]:text-[13.5px] [&_li]:text-text-muted [&_strong]:text-fg-3">
                        <Markdown>{turn.reasoning.text}</Markdown>
                      </div>
                    </ThinkingBlock>
                  )}

                  {turn.tools.length > 0 && (
                    <ToolCallGroup
                      calls={turn.tools.map(toToolCall)}
                      onOpenTrace={(call) => call.id && onOpenTrace(turn.id, call.id)}
                    />
                  )}

                  {turn.approvals.map((a) => (
                    <ApprovalRequest
                      key={a.id}
                      name={a.name}
                      server={a.server}
                      args={a.args}
                      state={a.state}
                      onResolve={(ok) => onApprove(turn.id, a.id, ok)}
                    />
                  ))}

                  {turn.consents.map((c, i) => (
                    <ConsentRequest key={`${c.url}-${i}`} url={c.url} server={c.server} />
                  ))}

                  {turn.text && <Markdown>{turn.text}</Markdown>}

                  {live && turn.status === 'streaming' && (
                    <span
                      aria-hidden="true"
                      className="inline-block w-[7px] h-[15px] -mt-[6px] bg-accent animate-ds-blink"
                    />
                  )}

                  {turn.citations.length > 0 && (
                    <ul className="m-0 p-0 list-none flex flex-wrap gap-2 text-[12px]">
                      {turn.citations.map((c, i) => {
                        const label = c.title ?? c.url ?? c.fileId ?? 'Source';
                        const host = hostOf(c.url);
                        const safe = host !== null;
                        return (
                          <li key={`${c.url ?? c.fileId}-${i}`}>
                            {isObsidianOpenUri(c.url) ? (
                              <a
                                href={c.url}
                                title="Open in Obsidian"
                                className="inline-flex items-center gap-1 rounded-sm bg-surface-active px-2 h-6 text-fg-3 hover:text-fg-1"
                              >
                                <Icon name="file-text" size={11} />
                                {label}
                                <span className="text-[11px] text-text-muted">Open in Obsidian</span>
                              </a>
                            ) : safe ? (
                              <a
                                href={c.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-sm bg-surface-active px-2 h-6 text-fg-3 hover:text-fg-1"
                              >
                                <Icon name="external-link" size={11} />
                                {label}
                                <span className="text-[11px] text-text-muted">↗ {host}</span>
                              </a>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-sm bg-surface-active px-2 h-6 text-fg-3">
                                <Icon name="file-text" size={11} />
                                {label}
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {turn.error && (
                    <div
                      role="alert"
                      className="flex items-center gap-[10px] flex-wrap text-[12.5px] text-fg-2"
                    >
                      <Icon name="triangle-alert" size={14} color="var(--accent)" />
                      <span className="min-w-0 break-words">{turn.error.message}</span>
                      {finished && turn.status === 'failed' && (
                        <Button
                          variant="link"
                          size="sm"
                          icon="rotate-ccw"
                          onClick={() => onRetryTurn(turnIndex)}
                        >
                          Retry
                        </Button>
                      )}
                    </div>
                  )}

                  {turn.status === 'cancelled' && (
                    <div className="flex items-center gap-[10px] text-[12.5px] text-text-muted">
                      <Icon name="square" size={12} />
                      <span>Stopped by you</span>
                      <Button
                        variant="link"
                        size="sm"
                        icon="rotate-ccw"
                        onClick={() => onRetryTurn(turnIndex)}
                      >
                        Retry
                      </Button>
                    </div>
                  )}

                  {turn.status === 'incomplete' && (
                    <div className="text-[12.5px] text-text-muted">
                      The response was cut off before it finished.
                    </div>
                  )}

                  {turn.status === 'completed' && (
                    <div className="flex items-center gap-[2px] -ml-[6px]">
                      <IconButton
                        icon={isCopied ? 'check' : 'copy'}
                        label="Copy"
                        size={28}
                        onClick={() => onCopyTurn(turn)}
                      />
                      <IconButton
                        icon="thumbs-up"
                        label="Good response"
                        size={28}
                        onClick={() => onToggleFeedback(turn.id, 'up')}
                        style={fbState === 'up' ? { color: 'var(--accent-text)' } : undefined}
                      />
                      <IconButton
                        icon="thumbs-down"
                        label="Bad response"
                        size={28}
                        onClick={() => onToggleFeedback(turn.id, 'down')}
                        style={fbState === 'down' ? { color: 'var(--accent-text)' } : undefined}
                      />
                      <IconButton
                        icon="rotate-ccw"
                        label="Regenerate"
                        size={28}
                        onClick={() => onRetryTurn(turnIndex)}
                      />
                      {turn.text && (
                        <IconButton
                          icon="panel-right"
                          label="Open in inspector"
                          size={28}
                          onClick={() => onOpenArtifact(turn.id)}
                        />
                      )}
                      {meta && (
                        <span className="ml-2 text-[12px] text-text-faint tabular-nums">{meta}</span>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>

      <div style={{ paddingLeft: threadPad, paddingRight: threadPad }} className="flex-none pb-3">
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
            running={running}
            onStop={onStop}
            context={chips}
            onRemoveContext={onRemoveChip}
            queue={queue.map((q) => q.text)}
            onRemoveQueued={onRemoveQueued}
            onRunQueued={onRunQueued}
            onAttach={onAttach}
            onMention={onMention}
            disclaimer={`${agentName} can make mistakes. Verify important information.`}
            menu={
              popMode && menuItems.length > 0 ? (
                <CommandMenu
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
