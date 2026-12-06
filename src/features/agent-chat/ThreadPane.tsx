import type React from 'react';
import { ArtifactCard } from '../../components/chat/ArtifactCard.tsx';
import { CommandMenu } from '../../components/chat/CommandMenu.tsx';
import { Composer } from '../../components/chat/Composer.tsx';
import { FollowUps } from '../../components/chat/FollowUps.tsx';
import { MessageHeader } from '../../components/chat/MessageHeader.tsx';
import { ThinkingBlock } from '../../components/chat/ThinkingBlock.tsx';
import { ToolCallGroup, type ToolCall } from '../../components/chat/ToolCallGroup.tsx';
import { UserMessage, type ContextRef } from '../../components/chat/UserMessage.tsx';
import { Button } from '../../components/core/Button.tsx';
import { Icon } from '../../components/core/Icon.tsx';
import { IconButton } from '../../components/core/IconButton.tsx';
import { DataTable } from '../../components/data/DataTable.tsx';
import { Breadcrumb, PaneHeader } from '../../components/panes/PaneHeader.tsx';
import { STARTERS } from './runtime/seedData.ts';
import type { PopoverMenuItem, PopoverMode } from './state/useAgentChat.ts';
import type {
  AgentTurn,
  ArtifactView,
  LayoutMode,
  QueueItem,
  Turn,
} from './types.ts';

const LAYOUT_OPTIONS: { value: LayoutMode; label: string }[] = [
  { value: 'chat-first', label: 'Chat' },
  { value: 'artifact-first', label: 'Artifact' },
  { value: 'focus', label: 'Focus' },
];

export interface ThreadPaneProps {
  agentName: string;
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
  scrollRef: React.RefObject<HTMLDivElement | null>;
  taRef: React.RefObject<HTMLTextAreaElement | null>;
  draft: string;
  onDraftChange: (val: string) => void;
  onComposerKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onSend: () => void;
  onSubmitPrompt: (text: string, ctx?: ContextRef[]) => void;
  onStop: () => void;
  chips: ContextRef[];
  onRemoveChip: (c: ContextRef) => void;
  queue: QueueItem[];
  onRemoveQueued: (index: number) => void;
  onRunQueued: (index: number) => void;
  popMode: PopoverMode;
  onClosePop: () => void;
  menuItems: PopoverMenuItem[];
  activeMenuIndex: number;
  onAttach: () => void;
  onMention: () => void;
  onCommand: () => void;
  openKeys: Record<string, boolean>;
  onToggleOpenKey: (key: string, next?: boolean) => void;
  onOpenArtifact: (view: ArtifactView) => void;
  onOpenTrace: (call: ToolCall) => void;
  copiedTurnId: string | null;
  onCopyTurn: (turn: AgentTurn) => void;
  feedback: Record<string, 'up' | 'down' | null>;
  onToggleFeedback: (turnId: string, dir: 'up' | 'down') => void;
  onRetryTurn: (turnIndex: number) => void;
}

export function ThreadPane({
  agentName,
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
  scrollRef,
  taRef,
  draft,
  onDraftChange,
  onComposerKeyDown,
  onSend,
  onSubmitPrompt,
  onStop,
  chips,
  onRemoveChip,
  queue,
  onRemoveQueued,
  onRunQueued,
  popMode,
  onClosePop,
  menuItems,
  activeMenuIndex,
  onAttach,
  onMention,
  onCommand,
  openKeys,
  onToggleOpenKey,
  onOpenArtifact,
  onOpenTrace,
  copiedTurnId,
  onCopyTurn,
  feedback,
  onToggleFeedback,
  onRetryTurn,
}: ThreadPaneProps) {
  const narrow = layout === 'artifact-first' && inspOpen;
  const threadMax = layout === 'focus' || !inspOpen ? '780px' : '100%';
  const threadPad = narrow ? '20px' : '28px';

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

            {narrow ? (
              <IconButton icon="share-2" label="Share" variant="outline" iconSize={14} />
            ) : (
              <Button variant="secondary" size="md" icon="share-2">
                Share
              </Button>
            )}

            <IconButton
              icon="panel-right"
              label={inspOpen ? 'Hide panel' : 'Show panel'}
              active={inspOpen}
              onClick={onToggleInsp}
            />
            <IconButton icon="ellipsis" label="More" />
          </>
        }
      >
        {!histOpen && (
          <IconButton
            icon="panel-left-open"
            label="Show chats"
            onClick={onShowHist}
          />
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
          style={{
            maxWidth: threadMax,
            padding: `28px ${threadPad}`,
          }}
          className="mx-auto flex flex-col gap-8"
        >
          {turns.length === 0 && (
            <div className="pt-14 flex flex-col gap-5">
              <div className="flex flex-col gap-[10px]">
                <div className="text-[11px] tracking-[0.08em] uppercase font-semibold text-accent-text">
                  New analysis
                </div>
                <h1 className="m-0 text-[32px] leading-[1.1] font-extrabold tracking-[-0.02em] text-fg-1">
                  What do you want to analyze?
                </h1>
                <p className="m-0 max-w-[560px] text-body leading-[1.6] text-fg-4 [text-wrap:pretty]">
                  Ask in plain language. {agentName} writes and runs the SQL, shows
                  every step, and builds charts and reports you can publish.
                </p>
              </div>

              <div className="flex items-center gap-2 text-[12.5px] text-text-muted">
                <Icon name="database" size={14} />
                <span>analytics_prod</span>
                <span className="text-border-hover">·</span>
                <Icon name="paperclip" size={14} />
                <span>2 uploaded files</span>
              </div>

              {/* Gap-on-rule 1px cell grid clipped to 12px outer radius */}
              <div
                style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}
                className="grid gap-[1px] bg-rule-strong border border-rule-strong rounded-xl overflow-hidden"
              >
                {STARTERS.map((st) => (
                  <button
                    key={st.title}
                    type="button"
                    onClick={() => onSubmitPrompt(st.prompt)}
                    className="flex flex-col items-start gap-2 p-4 bg-surface-starter hover:bg-surface-message border-0 text-inherit font-sans text-left cursor-pointer transition-colors duration-150"
                  >
                    <Icon name={st.icon} size={18} color="var(--accent)" />
                    <span className="text-[14px] font-semibold text-fg-1">
                      {st.title}
                    </span>
                    <span className="text-[13px] text-text-muted leading-[1.5]">
                      {st.prompt}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {turns.map((turn, turnIndex) => {
            if (turn.role === 'user') {
              return (
                <article key={turn.id} className="flex flex-col gap-[10px]">
                  <MessageHeader role="user" time={turn.time} />
                  <UserMessage context={turn.context}>{turn.text}</UserMessage>
                </article>
              );
            }

            const thKey = `th:${turn.id}`;
            const hasThinking = Boolean(turn.thinking.text || turn.thinking.live);
            const isLastTurn = turnIndex === turns.length - 1;
            const fbState = feedback[turn.id];
            const isCopied = copiedTurnId === turn.id;

            return (
              <article key={turn.id} className="flex flex-col gap-[10px]">
                <MessageHeader role="agent" name={agentName} time={turn.time} />

                <div className="flex flex-col gap-[14px]">
                  {hasThinking && (
                    <ThinkingBlock
                      live={turn.thinking.live}
                      duration={turn.thinking.duration}
                      open={openKeys[thKey] ?? turn.thinking.live}
                      onToggle={(next) => onToggleOpenKey(thKey, next)}
                    >
                      {turn.thinking.text}
                    </ThinkingBlock>
                  )}

                  {turn.tools.length > 0 && (
                    <ToolCallGroup
                      calls={turn.tools}
                      onOpenTrace={onOpenTrace}
                    />
                  )}

                  {turn.blocks.map((block, bi) => {
                    if (block.type === 'p') {
                      const showCaret =
                        Boolean(turn.streaming) && bi === turn.blocks.length - 1;
                      return (
                        <p
                          key={bi}
                          className="m-0 text-body leading-[1.65] text-text-body [text-wrap:pretty]"
                        >
                          {block.parts.map((pt, pi) => (
                            <span
                              key={pi}
                              style={{
                                fontWeight: pt.bold ? 600 : 400,
                                color: pt.bold ? 'var(--fg-1)' : 'var(--fg-body)',
                              }}
                            >
                              {pt.text}
                            </span>
                          ))}
                          {showCaret && (
                            <span
                              aria-hidden="true"
                              className="inline-block w-[7px] h-[15px] ml-[2px] -mb-[2px] bg-accent animate-ds-blink"
                            />
                          )}
                        </p>
                      );
                    }

                    if (block.type === 'h') {
                      return (
                        <h3
                          key={bi}
                          className="m-0 mt-[6px] text-[15px] leading-[1.3] font-bold tracking-[-0.005em] text-fg-1"
                        >
                          {block.text}
                        </h3>
                      );
                    }

                    if (block.type === 'ul') {
                      return (
                        <ul
                          key={bi}
                          className="m-0 p-0 list-none flex flex-col gap-2"
                        >
                          {block.items.map((itemParts, ii) => (
                            <li
                              key={ii}
                              className="flex gap-3 text-body leading-[1.65] text-text-body [text-wrap:pretty]"
                            >
                              <span className="flex-none w-[5px] h-[5px] rounded-full mt-[10px] bg-text-muted" />
                              <span>
                                {itemParts.map((pt, pi) => (
                                  <span
                                    key={pi}
                                    style={{
                                      fontWeight: pt.bold ? 600 : 400,
                                      color: pt.bold ? 'var(--fg-1)' : 'var(--fg-body)',
                                    }}
                                  >
                                    {pt.text}
                                  </span>
                                ))}
                              </span>
                            </li>
                          ))}
                        </ul>
                      );
                    }

                    if (block.type === 'table') {
                      return (
                        <DataTable
                          key={bi}
                          columns={block.columns}
                          rows={block.rows}
                          totalRow={block.totalRow}
                        />
                      );
                    }

                    return (
                      <ArtifactCard
                        key={bi}
                        type={block.target === 'report' ? 'report' : block.target === 'table' ? 'table' : 'dashboard'}
                        title={block.title}
                        kind={block.kind}
                        meta={block.meta}
                        onOpen={() => onOpenArtifact(block.target)}
                      />
                    );
                  })}

                  {turn.stopped && (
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

                  {turn.done && (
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
                        style={
                          fbState === 'up'
                            ? { color: 'var(--accent-text)' }
                            : undefined
                        }
                      />
                      <IconButton
                        icon="thumbs-down"
                        label="Bad response"
                        size={28}
                        onClick={() => onToggleFeedback(turn.id, 'down')}
                        style={
                          fbState === 'down'
                            ? { color: 'var(--accent-text)' }
                            : undefined
                        }
                      />
                      <IconButton
                        icon="rotate-ccw"
                        label="Regenerate"
                        size={28}
                        onClick={() => onRetryTurn(turnIndex)}
                      />
                      {turn.meta && (
                        <span className="ml-2 text-[12px] text-text-faint tabular-nums">
                          {turn.meta}
                        </span>
                      )}
                    </div>
                  )}

                  {turn.followups && turn.done && isLastTurn && (
                    <FollowUps
                      items={turn.followups}
                      onSelect={(f) => onSubmitPrompt(f)}
                    />
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>

      <div
        style={{ paddingLeft: threadPad, paddingRight: threadPad }}
        className="flex-none pb-3"
      >
        <div style={{ maxWidth: threadMax }} className="mx-auto">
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
            onCommand={onCommand}
            disclaimer={`${agentName} can make mistakes. Check figures against the source query before you publish.`}
            menu={
              popMode ? (
                <CommandMenu
                  title={popMode === 'slash' ? 'Commands' : 'Add context'}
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
