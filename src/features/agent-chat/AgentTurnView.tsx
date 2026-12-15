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
import type { AgentTurn, ToolRecord } from './types.ts';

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
  const ledger = deriveLedger(turn, now);
  const thKey = `th:${turn.id}`;
  const reasoningSecs = secs(turn.reasoning.startedAt, turn.reasoning.endedAt);
  const firstPending = turn.approvals.find((a) => a.state === 'pending');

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

        {/* Reasoning summaries are optional upstream; render only if any arrived. */}
        {turn.reasoning.text && (
          <LedgerRow narrow={narrow} cell={ledger.reasoning}>
            <ThinkingBlock
              live={turn.reasoning.live}
              duration={reasoningSecs != null ? fmtSecs(reasoningSecs) : undefined}
              open={openKeys[thKey] ?? turn.reasoning.live}
              onToggle={(next) => onToggleOpenKey(thKey, next)}
            >
              {/* Summaries arrive as markdown (bold headings per step). Same safe renderer as
                  the answer; descendant overrides keep it in the muted thinking tone. */}
              <div className="[&_p]:text-ui [&_p]:text-text-muted [&_li]:text-ui [&_li]:text-text-muted [&_strong]:text-fg-3">
                <Markdown>{turn.reasoning.text}</Markdown>
              </div>
            </ThinkingBlock>
          </LedgerRow>
        )}

        {turn.tools.map((t, i) => (
          <LedgerRow key={t.id} narrow={narrow} cell={ledger.tools[t.id]}>
            <ToolCallRow
              call={toToolCall(t)}
              callKey={t.id}
              first={i === 0}
              onOpenTrace={(call) => call.id && onOpenTrace(turn.id, call.id)}
            />
          </LedgerRow>
        ))}

        {turn.approvals.map((a) => (
          <LedgerRow key={a.id} narrow={narrow} cell={a === firstPending ? ledger.approval : undefined}>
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
        ))}

        {turn.consents.map((c, i) => (
          <LedgerRow key={`${c.url}-${i}`} narrow={narrow}>
            <ConsentRequest url={c.url} server={c.server} />
          </LedgerRow>
        ))}

        {turn.text && (
          <LedgerRow narrow={narrow} cell={ledger.answer}>
            <Markdown>{turn.text}</Markdown>
          </LedgerRow>
        )}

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
              The response was cut off before it finished.
            </div>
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
