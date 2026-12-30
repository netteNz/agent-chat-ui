import { ApprovalRequest, ConsentRequest } from '../../components/chat/ApprovalRequest.tsx';
import { formatValue } from '../../components/chat/formatValue.ts';
import { hostOf, isObsidianOpenUri } from '../../components/chat/links.ts';
import { Markdown } from '../../components/chat/Markdown.tsx';
import { MessageHeader } from '../../components/chat/MessageHeader.tsx';
import {
  LedgerInline,
  LedgerRow,
  TurnGrid,
} from '../../components/chat/RunLedger.tsx';
import { useNow } from '../../components/chat/ledgerHooks.ts';
import { ThinkingBlock } from '../../components/chat/ThinkingBlock.tsx';
import { ToolCallRow, type ToolCall } from '../../components/chat/ToolCallGroup.tsx';
import { Button } from '../../components/core/Button.tsx';
import { Icon } from '../../components/core/Icon.tsx';
import { IconButton } from '../../components/core/IconButton.tsx';
import { deriveLedger, fmtSecs, secs } from './ledger.ts';
import { isUntimed, type AgentTurn, type ToolRecord } from './types.ts';

/** Foundry tool record -> design-system ToolCall row. */
function toToolCall(t: ToolRecord): ToolCall {
  const d = secs(t.startedAt, t.endedAt);
  return {
    id: t.id,
    name: t.name,
    // MCP rows show the server label. Plain function tools are the common case, so "function"
    // on every row is noise; other kinds (file search, code interpreter…) still say what they are.
    target: t.server ?? (t.kind === 'function' ? undefined : t.kind),
    status: t.status,
    duration: d != null ? fmtSecs(d) : undefined,
    input: formatValue(t.args) || undefined,
    output: formatValue(t.output) || undefined,
    error: t.error,
  };
}

export interface AgentTurnViewProps {
  turn: AgentTurn;
  turnIndex: number;
  agentName: string;
  /** Thread is too narrow for the gutter: show the ledger as one inline line instead. */
  narrow: boolean;
  openKeys: Record<string, boolean>;
  onToggleOpenKey: (key: string, next?: boolean) => void;
  onOpenTrace: (turnId: string, toolId: string) => void;
  onApprove: (turnId: string, approvalId: string, approve: boolean) => void;
  isCopied: boolean;
  onCopyTurn: (turn: AgentTurn) => void;
  feedback: 'up' | 'down' | null | undefined;
  onToggleFeedback: (turnId: string, dir: 'up' | 'down') => void;
  onRetryTurn: (turnIndex: number) => void;
  onOpenArtifact: (turnId: string) => void;
}

/** One agent turn laid out on the run ledger: a gutter entry per block, rule down the side. */
export function AgentTurnView({
  turn,
  turnIndex,
  agentName,
  narrow,
  openKeys,
  onToggleOpenKey,
  onOpenTrace,
  onApprove,
  isCopied,
  onCopyTurn,
  feedback: fbState,
  onToggleFeedback,
  onRetryTurn,
  onOpenArtifact,
}: AgentTurnViewProps) {
  const live = turn.status === 'streaming' || turn.status === 'awaiting_approval';
  // Only a live turn ticks; finished turns never subscribe, so history costs no re-renders.
  const now = useNow(live);
  // Claim "no answer" only when we know the run finished: a live turn, or stored rounds whose
  // last one didn't ask for tools. Anything that already explains the silence wins.
  const lastRound = turn.rounds[turn.rounds.length - 1];
  const noAnswer =
    turn.status === 'completed' &&
    !turn.text.trim() &&
    (!isUntimed(turn) || (lastRound != null && lastRound.finishReason !== 'tool_calls')) &&
    !turn.error &&
    turn.consents.length === 0 &&
    !turn.tools.some((t) => t.status === 'cancelled') &&
    !turn.approvals.some((a) => a.state === 'pending' || a.state === 'unknown');
  const ledger = deriveLedger(turn, now);

  return (
    <article className="flex flex-col">
      <TurnGrid failed={ledger.state === 'failed'}>
        <LedgerRow
          narrow={narrow}
          cell={{ text: ledger.time, tone: 'default' }}
        >
          <MessageHeader role="agent" name={agentName} />
        </LedgerRow>

        {narrow && (
          <LedgerRow narrow>
            <LedgerInline items={ledger.summary} />
          </LedgerRow>
        )}

        {/* Steps in the order they happened. Blocks are only ever appended, so the index is a
            stable key. */}
        {turn.blocks.map((block, i) => {
          const cell = ledger.blocks[i];
          switch (block.type) {
            case 'reasoning': {
              const key = `th:${turn.id}:${i}`;
              const d = secs(block.startedAt, block.endedAt);
              return (
                <LedgerRow key={i} narrow={narrow} cell={cell}>
                  <ThinkingBlock
                    live={block.live}
                    duration={d != null ? fmtSecs(d) : undefined}
                    open={openKeys[key] ?? block.live}
                    onToggle={(next) => onToggleOpenKey(key, next)}
                  >
                    {/* Summaries arrive as markdown (bold headings per step). Same safe renderer
                        as the answer; descendant overrides keep it in the muted thinking tone. */}
                    <div className="[&_p]:text-ui [&_p]:text-text-muted [&_li]:text-ui [&_li]:text-text-muted [&_strong]:text-fg-3">
                      <Markdown>{block.text}</Markdown>
                    </div>
                  </ThinkingBlock>
                </LedgerRow>
              );
            }
            case 'text':
              // Models often send bare line breaks before a tool call; that is not a step.
              if (!block.text.trim()) return null;
              return (
                <LedgerRow key={i} narrow={narrow} cell={cell}>
                  <Markdown>{block.text}</Markdown>
                </LedgerRow>
              );
            case 'tool': {
              const t = turn.tools.find((x) => x.id === block.id);
              if (!t) return null;
              return (
                <LedgerRow key={i} narrow={narrow} cell={cell}>
                  <ToolCallRow
                    call={toToolCall(t)}
                    callKey={t.id}
                    // Only a run of adjacent calls is ruled off from one another.
                    first={turn.blocks[i - 1]?.type !== 'tool'}
                    onOpenTrace={(call) => call.id && onOpenTrace(turn.id, call.id)}
                  />
                </LedgerRow>
              );
            }
            case 'approval': {
              const a = turn.approvals.find((x) => x.id === block.id);
              if (!a) return null;
              return (
                <LedgerRow key={i} narrow={narrow} cell={cell}>
                  <ApprovalRequest
                    name={a.name}
                    server={a.server}
                    args={a.args}
                    // Safety net: a finished turn can't take a decision, whatever its record says.
                    state={!live && a.state === 'pending' ? 'unknown' : a.state}
                    resolvedBy={a.resolvedBy}
                    onResolve={(ok) => onApprove(turn.id, a.id, ok)}
                  />
                </LedgerRow>
              );
            }
            case 'consent': {
              const c = turn.consents[block.index];
              if (!c) return null;
              return (
                <LedgerRow key={i} narrow={narrow}>
                  <ConsentRequest url={c.url} server={c.server} />
                </LedgerRow>
              );
            }
          }
        })}

        {turn.citations.length > 0 && (
          <LedgerRow narrow={narrow}>
            <ul className="m-0 p-0 list-none flex flex-wrap gap-2 text-meta">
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
                        <span className="text-meta text-text-muted">Open in Obsidian</span>
                      </a>
                    ) : safe ? (
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${label} (opens ${host} in a new tab)`}
                        className="inline-flex items-center gap-1 rounded-sm bg-surface-active px-2 h-6 text-fg-3 hover:text-fg-1"
                      >
                        <Icon name="external-link" size={11} />
                        {label}
                        <span className="text-meta text-text-muted">{host}</span>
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
          </LedgerRow>
        )}

        {turn.error && (
          <LedgerRow narrow={narrow} cell={ledger.state === 'failed' ? ledger.footer : undefined}>
            {/* What happened + what to do: a plain sentence and Retry; the raw (often technical)
                message is tucked behind "Details". */}
            <div role="alert" className="flex flex-col gap-1 text-ui text-fg-2">
              <div className="flex items-center gap-[10px] flex-wrap">
                <Icon name="triangle-alert" size={14} color="var(--loss)" />
                <span>This response didn’t finish.</span>
                {!live && turn.status === 'failed' && (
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
              <details className="text-text-muted">
                <summary className="cursor-pointer w-fit focus-inset">Details</summary>
                <p className="m-0 mt-1 break-words">{turn.error.message}</p>
              </details>
            </div>
          </LedgerRow>
        )}

        {turn.status === 'cancelled' && (
          <LedgerRow narrow={narrow} cell={ledger.footer}>
            <div className="flex items-center gap-[10px] text-ui text-text-muted">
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
          </LedgerRow>
        )}

        {turn.status === 'incomplete' && (
          <LedgerRow narrow={narrow} cell={ledger.footer}>
            <div className="text-ui text-text-muted">
              {turn.stopReason === 'max_output_tokens'
                ? 'Stopped at the output token limit'
                : 'The response was cut off before it finished.'}
            </div>
          </LedgerRow>
        )}

        {noAnswer && (
          <LedgerRow narrow={narrow}>
            <div className="text-ui text-text-muted">The model finished without an answer</div>
          </LedgerRow>
        )}

        {turn.status === 'completed' && (
          <LedgerRow narrow={narrow} cell={ledger.footer}>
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
                tone={fbState === 'up' ? 'accent' : 'default'}
              />
              <IconButton
                icon="thumbs-down"
                label="Bad response"
                size={28}
                onClick={() => onToggleFeedback(turn.id, 'down')}
                tone={fbState === 'down' ? 'accent' : 'default'}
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
            </div>
          </LedgerRow>
        )}

        {/* Live cursor: replaces the old blinking text caret. Streaming only (not while the
            run waits on an approval). The row gives the rule a stable foot to sit on. */}
        {turn.status === 'streaming' && !narrow && (
          <LedgerRow cursor>
            <span className="block h-4" />
          </LedgerRow>
        )}
      </TurnGrid>
    </article>
  );
}
