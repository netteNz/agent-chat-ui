import React from 'react';
import { Markdown } from '../../components/chat/Markdown.tsx';
import { hostOf, isHttpUrl, isObsidianOpenUri } from '../../components/chat/links.ts';
import { formatValue } from '../../components/chat/formatValue.ts';
import { Button } from '../../components/core/Button.tsx';
import { Icon } from '../../components/core/Icon.tsx';
import { IconButton } from '../../components/core/IconButton.tsx';
import { SearchInput } from '../../components/core/SearchInput.tsx';
import { Tabs } from '../../components/core/Tabs.tsx';
import { SectionLabel } from '../../components/panes/ConversationItem.tsx';
import { FileRow } from '../../components/panes/FileRow.tsx';
import { PaneHeader } from '../../components/panes/PaneHeader.tsx';
import { TraceSpan } from '../../components/panes/TraceSpan.tsx';
import { contextUsed, fmtMs, fmtSpeed, turnSpeed } from './metrics.ts';
import { isActive, isUntimed, type AgentTurn, type AttachedFile, type InspectorTab } from './types.ts';

export interface InspectorPaneProps {
  /** Render as a right-edge sheet over the thread (narrow viewports) instead of a grid column. */
  overlay?: boolean;
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  artifactTurn: AgentTurn | null;
  traceTurn: AgentTurn | null;
  activeModelLabel?: string | null;
  canAttachFiles?: boolean;
  /** Attaching is blocked because no models exist, not because of the current one. */
  noModels?: boolean;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
  onClose: () => void;
  openKeys: Record<string, boolean>;
  onToggleOpenKey: (key: string, next?: boolean) => void;
  fileSearch: string;
  onFileSearchChange: (q: string) => void;
  files: AttachedFile[];
  chipLabels: string[];
  onAddFile: (f: AttachedFile) => void;
  onUpload: () => void;
}

interface SpanData {
  id: string;
  name: string;
  kind: 'tool' | 'model';
  target: string;
  start: number;
  /** Undefined for untimed (reloaded) turns. */
  duration?: number;
  input?: string;
  output?: string;
}

const clock = (sec?: number): string =>
  sec == null
    ? ''
    : new Date(sec * 1000).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      });

/** Build trace spans from server timestamps (no per-item times upstream; backend stamps `at`). */
function buildSpans(turn: AgentTurn): { spans: SpanData[]; total: number } {
  // Reloaded turns have no timestamps at all: list the tool calls (real data) with no
  // durations, and skip the reasoning/message spans, which exist only as timed intervals.
  if (isUntimed(turn)) {
    return {
      total: 0,
      spans: turn.tools.map((t) => ({
        id: t.id,
        name: t.name,
        kind: 'tool' as const,
        target: t.server ?? t.kind,
        start: 0,
        input: formatValue(t.args) || undefined,
        output: formatValue(t.error ?? t.output) || undefined,
      })),
    };
  }
  const t0 = turn.startedAt ?? 0;
  const end = turn.endedAt ?? turn.tools.reduce((m, t) => Math.max(m, t.endedAt ?? t.startedAt ?? 0), t0);
  const total = Math.max(end - t0, 0.1);
  const spans: SpanData[] = [];
  // One model span per reasoning / answer segment; the first keeps the plain id.
  let reasoned = 0;
  let answered = 0;
  const spanId = (base: string, n: number) => (n === 0 ? base : `${base}:${n}`);
  for (const b of turn.blocks) {
    if ((b.type !== 'reasoning' && b.type !== 'text') || b.startedAt == null) continue;
    const thinking = b.type === 'reasoning';
    spans.push({
      id: thinking ? spanId('reasoning', reasoned++) : spanId('message', answered++),
      name: thinking ? 'reasoning' : 'message',
      kind: 'model',
      target: thinking ? 'summary' : 'answer',
      start: b.startedAt - t0,
      duration: Math.max((b.endedAt ?? end) - b.startedAt, 0),
      output: thinking ? b.text : undefined,
    });
  }
  for (const t of turn.tools) {
    const s = t.startedAt ?? t0;
    spans.push({
      id: t.id,
      name: t.name,
      kind: 'tool',
      target: t.server ?? t.kind,
      start: s - t0,
      duration: Math.max((t.endedAt ?? end) - s, 0),
      input: formatValue(t.args) || undefined,
      output: formatValue(t.error ?? t.output) || undefined,
    });
  }
  return { spans: spans.sort((a, b) => a.start - b.start), total };
}

/** One row per model round; only the tokens of the last one are still in context. */
function RoundTable({ turn }: { turn: AgentTurn }) {
  const single = turn.rounds.length === 1;
  return (
    <table aria-label="Model rounds" className="w-full border-collapse text-meta tabular-nums">
      <thead>
        <tr className="text-text-label">
          {['Round', 'Tokens in', 'Tokens out', 'Tok/s', 'First token'].map((h) => (
            <th key={h} scope="col" className="py-1 pl-2 first:pl-0 text-right first:text-left font-semibold">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="text-fg-2">
        {turn.rounds.map(({ usage }, i) => {
          const speed = usage?.genMs
            ? (usage.output / usage.genMs) * 1000
            : single
              ? turnSpeed(turn)
              : undefined;
          return (
            <tr key={i} className="border-t border-rule">
              {[
                i + 1,
                usage ? usage.input.toLocaleString() : '—',
                usage ? usage.output.toLocaleString() : '—',
                fmtSpeed(speed),
                fmtMs(usage?.ttftMs),
              ].map((v, col) => (
                <td key={col} className="py-1 pl-2 first:pl-0 text-right first:text-left">
                  {v}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const Empty = ({ children }: { children: string }) => (
  <div className="p-5 text-ui leading-[1.6] text-text-muted">{children}</div>
);

export function InspectorPane({
  overlay = false,
  tab,
  onTabChange,
  artifactTurn,
  traceTurn,
  activeModelLabel = null,
  canAttachFiles = true,
  noModels = false,
  fullscreen,
  onToggleFullscreen,
  onClose,
  openKeys,
  onToggleOpenKey,
  fileSearch,
  onFileSearchChange,
  files,
  chipLabels,
  onAddFile,
  onUpload,
}: InspectorPaneProps) {
  const trace = traceTurn ? buildSpans(traceTurn) : null;
  const untimed = traceTurn ? isUntimed(traceTurn) : false;
  const speed = traceTurn ? turnSpeed(traceTurn) : undefined;
  const context = traceTurn ? contextUsed(traceTurn) : undefined;
  const fq = fileSearch.trim().toLowerCase();
  const shownFiles = files.filter((f) => !fq || f.filename.toLowerCase().includes(fq));

  const tabs = [
    { value: 'artifact', label: 'Artifact', icon: 'layout-dashboard' },
    { value: 'trace', label: 'Trace', icon: 'list-tree', count: trace && !untimed ? String(trace.spans.length) : undefined },
    { value: 'files', label: 'Files', icon: 'database', count: files.length ? String(files.length) : undefined },
  ];

  const title = artifactTurn?.text
    .split('\n')
    .find((l) => l.trim())
    ?.replace(/^#+\s*/, '')
    // The title is plain text, so drop inline markdown emphasis/code marks ("**two**" → "two").
    // Single underscores are left alone: they're usually part of identifiers like vault_search.
    .replace(/\*\*|__|\*|`|~~/g, '')
    .slice(0, 90);

  // As an overlay sheet the inspector is modal: move focus in, keep Tab inside, and give focus
  // back to whatever opened it when the sheet closes (or stops being a sheet).
  const sheetRef = React.useRef<HTMLElement | null>(null);
  React.useEffect(() => {
    if (!overlay) return;
    const sheet = sheetRef.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    sheet?.focus();
    return () => {
      const active = document.activeElement;
      // Only steal focus back if it's still in the sheet (or lost to <body>).
      if (!active || active === document.body || sheet?.contains(active)) opener?.focus();
    };
  }, [overlay]);

  const trapTab = (e: React.KeyboardEvent<HTMLElement>) => {
    if (!overlay || e.key !== 'Tab' || !sheetRef.current) return;
    const focusables = Array.from(
      sheetRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
      ),
    );
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!first || !last) return;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === sheetRef.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <aside
      ref={sheetRef}
      aria-label="Inspector"
      {...(overlay ? { role: 'dialog', 'aria-modal': true, tabIndex: -1, onKeyDown: trapTab } : {})}
      className={[
        'flex flex-col min-w-0 min-h-0 bg-surface-pane border-l-2 border-rule-strong overflow-hidden',
        overlay
          ? 'absolute inset-y-0 right-0 z-30 w-[min(var(--inspector-w),100%)] shadow-popover'
          : 'col-start-4 row-start-1',
      ].join(' ')}
    >
      <PaneHeader
        style={{ paddingLeft: 12, paddingRight: 10 }}
        actions={<IconButton icon="x" label="Close panel" onClick={onClose} />}
      >
        <Tabs items={tabs} value={tab} onChange={(v) => onTabChange(v as InspectorTab)} />
      </PaneHeader>

      {tab === 'artifact' && (
        <div className="flex-1 min-h-0 flex flex-col">
          {!artifactTurn ? (
            <Empty>
              Nothing to show yet. Use “Open in inspector” on an answer to read it here.
            </Empty>
          ) : (
            <>
              <div className="flex-none pt-4 px-5 pb-[14px] flex flex-col gap-3 border-b-2 border-rule-strong">
                <div className="flex flex-col gap-1">
                  <h2 className="m-0 text-title leading-[1.2] font-extrabold tracking-[-0.015em] text-fg-1">
                    {title}
                  </h2>
                  <span className="flex gap-3 text-meta text-text-muted">
                    {artifactTurn.time && <span>{artifactTurn.time}</span>}
                    <span>
                      {artifactTurn.citations.length}{' '}
                      {artifactTurn.citations.length === 1 ? 'source' : 'sources'}
                    </span>
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Button
                    variant="secondary"
                    size="md"
                    icon="copy"
                    onClick={() => void navigator.clipboard?.writeText(artifactTurn.text)}
                  >
                    Copy
                  </Button>
                  <IconButton
                    icon="download"
                    label="Download .md"
                    variant="outline"
                    iconSize={15}
                    onClick={() => download('answer.md', artifactTurn.text)}
                  />
                  <div className="flex-1" />
                  <IconButton
                    icon={fullscreen ? 'minimize-2' : 'maximize-2'}
                    label={fullscreen ? 'Exit full screen' : 'Open full screen'}
                    variant="outline"
                    active={fullscreen}
                    iconSize={15}
                    onClick={onToggleFullscreen}
                  />
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-auto p-5">
                <article className="max-w-[680px] flex flex-col gap-[14px]">
                  <Markdown>{artifactTurn.text}</Markdown>
                  {artifactTurn.citations.length > 0 && (
                    <div className="mt-[6px] pt-3 border-t border-rule text-meta leading-[1.7] text-text-label">
                      <div className="text-meta font-semibold mb-1">
                        Sources
                      </div>
                      {artifactTurn.citations.map((c, i) => (
                        <div key={`${c.url ?? c.fileId}-${i}`}>
                          {isObsidianOpenUri(c.url) ? (
                            <a
                              href={c.url}
                              className="text-accent-text underline underline-offset-2"
                            >
                              {c.title ?? 'Open in Obsidian'}
                            </a>
                          ) : isHttpUrl(c.url) ? (
                            <>
                            <a
                              href={c.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`${c.title ?? c.url} (opens ${hostOf(c.url)} in a new tab)`}
                              className="text-accent-text underline underline-offset-2"
                            >
                              {c.title ?? c.url}
                            </a>
                            <span aria-hidden="true" className="ml-1 text-meta">{hostOf(c.url)}</span>
                            </>
                          ) : (
                            <span>{c.title ?? c.fileId}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'trace' && (
        <div className="flex-1 min-h-0 overflow-auto flex flex-col">
          {!traceTurn || !trace ? (
            <Empty>No run yet. Send a message to see its trace.</Empty>
          ) : (
            <>
              <div className="px-5 py-4 flex flex-col gap-3 border-b-2 border-rule-strong">
                <div className="flex items-center gap-x-3 gap-y-1 text-meta text-text-muted flex-wrap">
                  <span className="text-fg-2 capitalize">{traceTurn.status.replace('_', ' ')}</span>
                  {activeModelLabel && <span className="text-fg-3">{activeModelLabel}</span>}
                  {traceTurn.startedAt != null && <span>Started {clock(traceTurn.startedAt)}</span>}
                  {/* "pending" only while a live run hasn't been assigned an id yet. */}
                  {(traceTurn.runId ?? (isActive(traceTurn) ? 'pending' : null)) && (
                    <span className="text-fg-5">{traceTurn.runId ?? 'pending'}</span>
                  )}
                </div>

                {/* Gap-on-rule 6-tile trace summary grid, 3 wide */}
                <div className="grid grid-cols-6 gap-[1px] bg-rule-strong border border-rule-strong rounded-xl overflow-hidden">
                  {[
                    traceTurn.endedAt == null && traceTurn.recordedSecs != null
                      ? // Reloaded: only the model rounds were timed, not tools or approval waits.
                        { label: 'Model time', value: `${traceTurn.recordedSecs.toFixed(1)}s` }
                      : { label: 'Duration', value: traceTurn.endedAt != null ? `${trace.total.toFixed(1)}s` : '—' },
                    { label: 'Tool calls', value: String(traceTurn.tools.length) },
                    { label: 'Context used', value: context != null ? context.toLocaleString() : '—' },
                    { label: 'Total input', value: traceTurn.usage ? traceTurn.usage.input.toLocaleString() : '—' },
                    { label: 'Total output', value: traceTurn.usage ? traceTurn.usage.output.toLocaleString() : '—' },
                    { label: 'Speed', value: speed != null ? `${fmtSpeed(speed)} tok/s` : '—' },
                  ].map((stat) => (
                    <div key={stat.label} className={`col-span-2 bg-surface-pane px-3 py-[10px] flex flex-col gap-[2px]`}>
                      <span className="text-meta text-text-label">{stat.label}</span>
                      <span className="text-heading font-bold text-fg-1 tabular-nums">{stat.value}</span>
                    </div>
                  ))}
                </div>
                {traceTurn.rounds.length > 0 && <RoundTable turn={traceTurn} />}
                {untimed && traceTurn.rounds.length === 0 && <p className="m-0 text-ui text-text-muted">Timing and usage aren't kept for reloaded turns.</p>}
              </div>

              {!untimed && (
                <div className="flex justify-between px-5 pt-[10px] pb-1 text-meta text-text-faint tabular-nums">
                  {[0, 0.25, 0.5, 0.75, 1].map((f) => (
                    <span key={f}>{(trace.total * f).toFixed(1)}s</span>
                  ))}
                </div>
              )}

              {trace.spans.length === 0 && <Empty>No steps recorded for this run.</Empty>}
              {trace.spans.map((span) => {
                const key = `tr:${span.id}`;
                return (
                  <TraceSpan
                    key={span.id}
                    name={span.name}
                    kind={span.kind}
                    target={span.target}
                    start={span.start}
                    duration={span.duration}
                    total={untimed ? undefined : trace.total}
                    input={span.input}
                    output={span.output}
                    open={!!openKeys[key]}
                    onToggle={(next) => onToggleOpenKey(key, next)}
                  />
                );
              })}
            </>
          )}
        </div>
      )}

      {tab === 'files' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-none px-4 py-[14px] flex gap-2 border-b-2 border-rule-strong">
            <SearchInput
              value={fileSearch}
              onChange={onFileSearchChange}
              placeholder="Search files"
              style={{ flex: 1 }}
            />
            <Button
              variant="secondary"
              size="md"
              icon="upload"
              disabled={!canAttachFiles}
              onClick={onUpload}
              style={{ height: 34 }}
            >
              Upload
            </Button>
          </div>
          {!canAttachFiles && (
            <div
              role="status"
              className="flex-none px-4 py-2 border-b border-rule text-meta text-text-muted"
            >
              {noModels
                ? 'File attachments aren’t available because no models are available.'
                : 'File attachments aren’t supported on local models.'}
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-auto px-2 pt-[6px] pb-4">
            <SectionLabel meta="This conversation">Files</SectionLabel>
            {shownFiles.map((f) => (
              <FileRow
                key={f.id}
                icon="file-spreadsheet"
                name={f.filename}
                meta={undefined}
                depth={0}
                inContext={chipLabels.includes(f.filename)}
                onAdd={() => onAddFile(f)}
              />
            ))}
            {shownFiles.length === 0 && (
              <div className="px-2 py-4 flex flex-col gap-2 text-ui text-text-muted">
                <span className="inline-flex items-center gap-2">
                  <Icon name="paperclip" size={14} />
                  {files.length === 0 ? 'No files yet.' : 'No files match.'}
                </span>
                <span>
                  {canAttachFiles
                    ? 'Upload with the button above, the paperclip, or by dropping files here.'
                    : noModels
                      ? 'Start the local model router and retry to upload attachments.'
                      : 'Switch to a model that supports files to upload attachments.'}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
