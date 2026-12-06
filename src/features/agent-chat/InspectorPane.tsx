import React from 'react';
import type { ContextRef } from '../../components/chat/UserMessage.tsx';
import { Collapse } from '../../components/core/Collapse.tsx';
import { Button } from '../../components/core/Button.tsx';
import { IconButton } from '../../components/core/IconButton.tsx';
import { SearchInput } from '../../components/core/SearchInput.tsx';
import { SegmentedControl } from '../../components/core/SegmentedControl.tsx';
import { Tabs } from '../../components/core/Tabs.tsx';
import { Tag } from '../../components/core/Tag.tsx';
import { BarChart } from '../../components/data/BarChart.tsx';
import { DataTable, type Column } from '../../components/data/DataTable.tsx';
import { KpiGrid } from '../../components/data/KpiGrid.tsx';
import { SectionLabel } from '../../components/panes/ConversationItem.tsx';
import { FileRow } from '../../components/panes/FileRow.tsx';
import { PaneHeader } from '../../components/panes/PaneHeader.tsx';
import { TraceSpan } from '../../components/panes/TraceSpan.tsx';
import {
  ARTIFACT_HEADERS,
  KNOWLEDGE_FILES,
  KPI_ITEMS,
  LARGEST_MOVERS,
  QUERY_RESULT_COLUMNS,
  QUERY_RESULT_ROWS,
  REVENUE_BY_SEGMENT,
  SCHEMAS,
  SLIPPED_RENEWALS,
  SQL_Q,
  TRACE_SPANS,
  TRACE_STATS,
  UPLOADED_FILES,
  WEEKLY_BOOKINGS,
} from './runtime/seedData.ts';
import type { ArtifactView, InspectorTab } from './types.ts';

const INSPECTOR_TABS = [
  { value: 'artifact', label: 'Artifact', icon: 'layout-dashboard' },
  { value: 'trace', label: 'Trace', icon: 'list-tree', count: '6' },
  { value: 'files', label: 'Files', icon: 'database', count: '11' },
];

const ARTIFACT_SEGMENTS = [
  { value: 'dash', label: 'Dashboard', icon: 'layout-dashboard' },
  { value: 'report', label: 'Report', icon: 'file-text' },
  { value: 'table', label: 'Data', icon: 'table' },
];

const SLIPPED_COLUMNS: Column[] = [
  { key: 'account', label: 'Account', align: 'left' },
  { key: 'arr', label: 'ARR', align: 'right' },
  { key: 'status', label: 'Order form', align: 'left' },
];

const MOVERS_COLUMNS: Column[] = [
  { key: 'account', label: 'Account', align: 'left' },
  { key: 'segment', label: 'Segment', align: 'left', muted: true },
  { key: 'delta', label: 'Δ Q3', align: 'right', tone: 'delta' },
  { key: 'reason', label: 'Reason', align: 'left' },
];

export interface InspectorPaneProps {
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  artifactView: ArtifactView;
  onArtifactViewChange: (view: ArtifactView) => void;
  dashVersion: number;
  published: boolean;
  onTogglePublish: () => void;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
  onClose: () => void;
  openKeys: Record<string, boolean>;
  onToggleOpenKey: (key: string, next?: boolean) => void;
  fileSearch: string;
  onFileSearchChange: (q: string) => void;
  openSchemas: Record<string, boolean>;
  onToggleSchema: (schemaId: string) => void;
  chips: ContextRef[];
  onAddChip: (kind: ContextRef['kind'], label: string) => void;
  onAttachSample: () => void;
}

export function InspectorPane({
  tab,
  onTabChange,
  artifactView,
  onArtifactViewChange,
  dashVersion,
  published,
  onTogglePublish,
  fullscreen,
  onToggleFullscreen,
  onClose,
  openKeys,
  onToggleOpenKey,
  fileSearch,
  onFileSearchChange,
  openSchemas,
  onToggleSchema,
  chips,
  onAddChip,
  onAttachSample,
}: InspectorPaneProps) {
  // Highlight the new v3 section only when the version actually increases
  // while this pane is mounted (not on tab switches or unrelated re-renders).
  const prevVersion = React.useRef(dashVersion);
  const [flashVersion, setFlashVersion] = React.useState<number | null>(null);
  React.useEffect(() => {
    if (dashVersion > prevVersion.current) setFlashVersion(dashVersion);
    prevVersion.current = dashVersion;
  }, [dashVersion]);

  const artHeader = ARTIFACT_HEADERS[artifactView];
  const artMeta =
    artifactView === 'dash'
      ? `v${dashVersion} · Updated ${dashVersion > 2 ? 'just now' : '10:42'} · 2 sources`
      : artHeader.meta;

  const inContext = (label: string) => chips.some((c) => c.label === label);
  const fq = fileSearch.trim().toLowerCase();

  const slippedRows = SLIPPED_RENEWALS.map((sr) => ({
    account: (
      <span>
        {sr.account} <span className="text-text-faint">{sr.cc}</span>
      </span>
    ),
    arr: sr.arr,
    status: (
      <span
        className={sr.status === 'Pending' ? 'text-accent-text' : 'text-fg-4'}
      >
        {sr.status}
      </span>
    ),
  }));

  const moversRows = LARGEST_MOVERS.map((m) => ({
    account: (
      <span>
        {m.account} <span className="text-text-faint">{m.cc}</span>
      </span>
    ),
    segment: m.segment,
    delta: m.delta,
    reason: (
      <Tag tone={m.reason === 'Churned' ? 'loss' : 'neutral'}>{m.reason}</Tag>
    ),
  }));

  const uploadedFiltered = UPLOADED_FILES.filter(
    (f) => !fq || f.name.toLowerCase().includes(fq),
  );
  const knowledgeFiltered = KNOWLEDGE_FILES.filter(
    (f) => !fq || f.name.toLowerCase().includes(fq),
  );

  return (
    <aside
      aria-label="Inspector"
      className="col-start-4 row-start-1 flex flex-col min-w-0 min-h-0 bg-surface-pane border-l-2 border-rule-strong overflow-hidden"
    >
      <PaneHeader
        style={{ paddingLeft: 12, paddingRight: 10 }}
        actions={
          <IconButton icon="x" label="Close panel" onClick={onClose} />
        }
      >
        <Tabs
          items={INSPECTOR_TABS}
          value={tab}
          onChange={(v) => onTabChange(v as InspectorTab)}
        />
      </PaneHeader>

      {tab === 'artifact' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-none pt-4 px-5 pb-[14px] flex flex-col gap-3 border-b-2 border-rule-strong">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] tracking-[0.08em] uppercase font-semibold text-accent-text">
                {artHeader.kind}
              </span>
              <h2 className="m-0 text-[20px] leading-[1.2] font-extrabold tracking-[-0.015em] text-fg-1">
                {artHeader.title}
              </h2>
              {artMeta && (
                <span className="text-[12.5px] text-text-muted">{artMeta}</span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <SegmentedControl
                options={ARTIFACT_SEGMENTS}
                value={artifactView}
                onChange={(v) => onArtifactViewChange(v as ArtifactView)}
              />
              <div className="flex-1" />
              <IconButton
                icon="download"
                label="Download"
                variant="outline"
                iconSize={15}
              />
              <IconButton
                icon={fullscreen ? 'minimize-2' : 'maximize-2'}
                label={fullscreen ? 'Exit full screen' : 'Open full screen'}
                variant="outline"
                active={fullscreen}
                iconSize={15}
                onClick={onToggleFullscreen}
              />
              <Button
                variant="primary"
                size="md"
                iconRight={published ? 'check' : 'arrow-up-right'}
                onClick={onTogglePublish}
                style={{ paddingLeft: 12, paddingRight: 12 }}
              >
                {published ? 'Published' : 'Publish'}
              </Button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-auto p-5">
            {artifactView === 'dash' && (
              <div className="flex flex-col gap-7">
                <KpiGrid items={KPI_ITEMS} />

                <BarChart
                  title="Revenue by segment"
                  subtitle="EMEA · FY26 Q2 vs Q3 · USD millions"
                  categories={REVENUE_BY_SEGMENT.categories}
                  series={REVENUE_BY_SEGMENT.series}
                  ticks={REVENUE_BY_SEGMENT.ticks}
                  max={REVENUE_BY_SEGMENT.max}
                  height={200}
                />

                <BarChart
                  title="Weekly bookings"
                  subtitle="EMEA · FY26 Q3 · USD millions · weeks 11–13 affected by slippage"
                  categories={WEEKLY_BOOKINGS.categories}
                  series={WEEKLY_BOOKINGS.series}
                  ticks={WEEKLY_BOOKINGS.ticks}
                  max={WEEKLY_BOOKINGS.max}
                  height={120}
                  showValues={false}
                  barGap={4}
                />

                {dashVersion > 2 && (
                  <section
                    className={[
                      'flex flex-col gap-[10px]',
                      flashVersion === dashVersion ? 'animate-ds-highlight' : '',
                    ].join(' ')}
                    // Clear after the highlight plays so a remount (tab switch) doesn't replay it.
                    onAnimationEnd={() => setFlashVersion(null)}
                  >
                    <div className="flex items-center gap-2">
                      <h4 className="m-0 text-[14px] font-bold text-fg-1">
                        Slipped renewals
                      </h4>
                      <Tag tone="accent">New in v3</Tag>
                    </div>
                    <DataTable columns={SLIPPED_COLUMNS} rows={slippedRows} />
                  </section>
                )}

                <section className="flex flex-col gap-[10px]">
                  <h4 className="m-0 text-[14px] font-bold text-fg-1">
                    Largest movers
                  </h4>
                  <DataTable columns={MOVERS_COLUMNS} rows={moversRows} />
                </section>
              </div>
            )}

            {artifactView === 'report' && (
              <article className="max-w-[640px] flex flex-col gap-[14px] text-[14px] leading-[1.7] text-fg-3">
                <h3 className="m-0 text-[24px] leading-[1.15] font-extrabold tracking-[-0.02em] text-fg-1">
                  EMEA Q3 revenue: what changed and why
                </h3>
                <div className="text-[12.5px] text-text-label">
                  Prepared for the CFO · Draft · FY26 Q3 close
                </div>
                <div className="h-[2px] bg-border" />

                <h5 className="m-0 mt-[6px] text-[11px] tracking-[0.08em] uppercase font-bold text-text-label">
                  Summary
                </h5>
                <p className="m-0 [text-wrap:pretty]">
                  EMEA revenue was <strong className="text-fg-1">$41.2M</strong> in
                  Q3, down <strong className="text-fg-1">8.4%</strong> from $45.0M in
                  Q2. The decline is concentrated in Mid-Market, which fell 25.5%.
                  Enterprise was flat and SMB grew 2.6%.
                </p>

                <h5 className="m-0 mt-[6px] text-[11px] tracking-[0.08em] uppercase font-bold text-text-label">
                  Drivers
                </h5>
                <p className="m-0 [text-wrap:pretty]">
                  <strong className="text-fg-1">Timing, $2.6M.</strong> Nine DACH
                  renewals moved from late September into October. Six have signed
                  order forms and will be recognised in Q4.
                </p>
                <p className="m-0 [text-wrap:pretty]">
                  <strong className="text-fg-1">Churn, $0.9M.</strong> Four UK
                  Mid-Market accounts did not renew after the July list-price
                  change.
                </p>
                <p className="m-0 [text-wrap:pretty]">
                  <strong className="text-fg-1">FX, $0.4M.</strong> EUR weakened
                  2.1% against USD at quarterly average rates.
                </p>

                <h5 className="m-0 mt-[6px] text-[11px] tracking-[0.08em] uppercase font-bold text-text-label">
                  Outlook
                </h5>
                <p className="m-0 [text-wrap:pretty]">
                  Adjusted for timing, EMEA is down 2.7%, in line with last year’s
                  seasonal Q3 dip. We expect $2.2M of the slipped renewals to land
                  in the first two weeks of Q4.
                </p>

                <div className="mt-[6px] pt-3 border-t border-rule text-[12px] leading-[1.6] text-text-label">
                  Sources: finance.fct_orders joined to finance.dim_accounts on the
                  FY26 fiscal calendar; pipeline_export_sep.xlsx (30 Sep snapshot).
                  FX at quarterly average rates from dim_fx_rates.
                </div>
              </article>
            )}

            {artifactView === 'table' && (
              <div className="flex flex-col gap-4">
                <DataTable
                  variant="grid"
                  columns={QUERY_RESULT_COLUMNS}
                  rows={QUERY_RESULT_ROWS}
                />
                <div className="flex flex-col gap-[6px]">
                  <span className="text-[11px] tracking-[0.08em] uppercase font-semibold text-text-label">
                    Query
                  </span>
                  <pre className="m-0 px-[14px] py-3 bg-surface-code border border-rule rounded-md font-mono text-[12px] leading-[1.6] text-fg-3 whitespace-pre overflow-auto">
                    {SQL_Q}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'trace' && (
        <div className="flex-1 min-h-0 overflow-auto flex flex-col">
          <div className="px-5 py-4 flex flex-col gap-3 border-b-2 border-rule-strong">
            <div className="flex items-center gap-2 text-[12.5px] text-text-muted">
              <span className="font-mono text-fg-2">run_4f2a91</span>
              <span className="text-border-hover">·</span>
              <span>Started 10:41:52</span>
              <span className="text-border-hover">·</span>
              <span className="text-fg-2">Succeeded</span>
            </div>

            {/* Gap-on-rule 4-tile trace summary grid */}
            <div className="grid grid-cols-4 gap-[1px] bg-rule-strong border border-rule-strong rounded-xl overflow-hidden">
              {TRACE_STATS.map((stat) => (
                <div
                  key={stat.label}
                  className="bg-surface-pane px-3 py-[10px] flex flex-col gap-[2px]"
                >
                  <span className="text-[11.5px] text-text-label">
                    {stat.label}
                  </span>
                  <span className="text-[17px] font-bold text-fg-1 tabular-nums">
                    {stat.value}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-between px-5 pt-[10px] pb-1 text-[11px] text-text-faint tabular-nums">
            <span>0s</span>
            <span>3s</span>
            <span>6s</span>
            <span>9s</span>
            <span>11.8s</span>
          </div>

          {TRACE_SPANS.map((span) => {
            const key = `tr:${span.id}`;
            return (
              <TraceSpan
                key={span.id}
                name={span.name}
                kind={span.kind}
                target={span.target}
                start={span.start}
                duration={span.duration}
                total={11.8}
                input={span.input}
                output={span.output}
                open={!!openKeys[key]}
                onToggle={(next) => onToggleOpenKey(key, next)}
              />
            );
          })}
        </div>
      )}

      {tab === 'files' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-none px-4 py-[14px] flex gap-2 border-b-2 border-rule-strong">
            <SearchInput
              value={fileSearch}
              onChange={onFileSearchChange}
              placeholder="Search tables and files"
              style={{ flex: 1 }}
            />
            <Button
              variant="secondary"
              size="md"
              icon="upload"
              onClick={onAttachSample}
              style={{ height: 34 }}
            >
              Upload
            </Button>
          </div>

          <div className="flex-1 min-h-0 overflow-auto px-2 pt-[6px] pb-4">
            <SectionLabel meta="analytics_prod · read-only · synced 4 min ago">
              Warehouse
            </SectionLabel>
            {SCHEMAS.map((sc) => {
              const tables = sc.tables.filter(
                (t) => !fq || t.name.toLowerCase().includes(fq),
              );
              if (fq && tables.length === 0) return null;
              const isOpen = fq ? true : !!openSchemas[sc.id];
              return (
                <div key={sc.id}>
                  <FileRow
                    icon="folder"
                    name={sc.id}
                    meta={`${sc.tables.length} tables`}
                    depth={0}
                    expandable
                    expanded={isOpen}
                    onToggle={() => onToggleSchema(sc.id)}
                  />
                  <Collapse open={isOpen}>
                    {tables.map((t) => (
                      <FileRow
                        key={t.name}
                        icon="table"
                        name={t.name}
                        meta={`${t.rows} rows`}
                        depth={1}
                        inContext={inContext(t.name)}
                        onAdd={() => onAddChip('table', t.name)}
                      />
                    ))}
                  </Collapse>
                </div>
              );
            })}

            {uploadedFiltered.length > 0 && (
              <>
                <SectionLabel meta="This chat">Uploaded</SectionLabel>
                {uploadedFiltered.map((f) => (
                  <FileRow
                    key={f.name}
                    icon="file-spreadsheet"
                    name={f.name}
                    meta={f.meta}
                    depth={0}
                    inContext={inContext(f.name)}
                    onAdd={() => onAddChip('file', f.name)}
                  />
                ))}
              </>
            )}

            {knowledgeFiltered.length > 0 && (
              <>
                <SectionLabel meta="Finance FY26">Knowledge</SectionLabel>
                {knowledgeFiltered.map((f) => (
                  <FileRow
                    key={f.name}
                    icon="file-text"
                    name={f.name}
                    meta={f.meta}
                    depth={0}
                    inContext={inContext(f.name)}
                    onAdd={() => onAddChip('doc', f.name)}
                  />
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
