import React from 'react';
import { Button } from '../../components/core/Button.tsx';
import { Icon } from '../../components/core/Icon.tsx';
import { Tag, type TagProps } from '../../components/core/Tag.tsx';
import { BarChart } from '../../components/data/BarChart.tsx';
import { DataTable, type Column } from '../../components/data/DataTable.tsx';
import { KpiGrid } from '../../components/data/KpiGrid.tsx';
import { PaneHeader } from '../../components/panes/PaneHeader.tsx';
import type {
  AvailableTask,
  BenchmarkManifest,
  BenchmarkRunSummary,
  GpuStatus,
  JobStatus,
  LiveJob,
  LiveTaskResult,
  StartRunPayload,
  VramConflict,
} from './types.ts';
import { useBenchmarks } from './useBenchmarks.ts';

// ---- formatting -----------------------------------------------------------

const NONE = '—';
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

const withUnit = (
  value: number | null | undefined,
  unit: string,
  format: Intl.NumberFormat = whole,
) => (value == null ? NONE : `${format.format(value)}${unit}`);
const tokPerS = (value: number | null | undefined) => withUnit(value, ' tok/s', oneDecimal);

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

const passRate = (r: BenchmarkRunSummary) => (r.tasksTotal > 0 ? r.tasksPassed / r.tasksTotal : 0);

/**
 * The runs that cover the most tasks. A quick check of one task can reach 100%, so pass rates are
 * only comparable among these.
 */
function widest(runs: BenchmarkRunSummary[]): BenchmarkRunSummary[] {
  const most = Math.max(0, ...runs.map((r) => r.tasksTotal));
  return runs.filter((r) => r.tasksTotal === most);
}

/** The row with the highest value, ignoring rows that don't have one. */
function best<T>(rows: T[], value: (row: T) => number | null): { row: T; value: number } | null {
  let top: { row: T; value: number } | null = null;
  for (const row of rows) {
    const v = value(row);
    if (v != null && (!top || v > top.value)) top = { row, value: v };
  }
  return top;
}

// ---- shared bits ----------------------------------------------------------

const CARD = 'bg-surface-pane border border-rule rounded-xl p-4 flex flex-col gap-4 min-w-0';

function Heading({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="m-0 text-heading font-bold text-fg-1">
      {children}
    </h2>
  );
}

function ErrorBanner({
  title,
  message,
  onDismiss,
}: {
  title: string;
  message: string;
  onDismiss?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-md bg-loss-tint px-3 py-2 text-ui text-fg-1"
    >
      <Icon name="triangle-alert" size={14} color="var(--loss)" className="mt-1" />
      <span className="flex-1 min-w-0 break-words">
        <strong className="font-semibold">{title}</strong> {message}
      </span>
      {onDismiss && (
        <Button size="sm" variant="ghost" onClick={onDismiss}>
          Dismiss
        </Button>
      )}
    </div>
  );
}

function PassTag({ passed }: { passed: boolean }) {
  return <Tag tone={passed ? 'gain' : 'loss'}>{passed ? 'Pass' : 'Fail'}</Tag>;
}

// ---- GPU strip ------------------------------------------------------------

function GpuStrip({ gpu }: { gpu: GpuStatus | null }) {
  const used = gpu?.vramUsedMib ?? null;
  const total = gpu?.vramTotalMib ?? null;
  const hasVram = used != null && total != null && total > 0;
  return (
    <section
      aria-label="GPU telemetry"
      className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-rule bg-surface-pane px-4 py-2 text-ui tabular-nums flex-none"
    >
      {!gpu ? (
        <span className="text-text-muted">Reading GPU telemetry</span>
      ) : !gpu.available ? (
        <Tag>GPU telemetry unavailable</Tag>
      ) : (
        <>
          <div className="flex items-center gap-3 flex-1 min-w-64">
            <span className="text-text-muted">VRAM</span>
            {hasVram && (
              <div
                role="meter"
                aria-label="VRAM used"
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={used}
                aria-valuetext={`${whole.format(used)} of ${whole.format(total)} MiB`}
                className="h-2 flex-1 max-w-80 rounded-full bg-surface-active overflow-hidden"
              >
                <div
                  className="h-full rounded-full bg-chart-model transition-[width] duration-(--dur-med)"
                  style={{ width: `${Math.min(100, (used / total) * 100)}%` }}
                />
              </div>
            )}
            <span className="text-fg-1">
              {hasVram ? `${whole.format(used)} / ${whole.format(total)} MiB` : NONE}
            </span>
          </div>
          <GpuReading label="GPU" value={withUnit(gpu.gpuUtilPct, '%')} />
          <GpuReading label="Power" value={withUnit(gpu.powerW, ' W')} />
          <GpuReading label="Temp" value={withUnit(gpu.tempC, ' °C')} />
        </>
      )}
    </section>
  );
}

function GpuReading({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex items-center gap-2">
      <span className="text-text-muted">{label}</span>
      <span className="text-fg-1">{value}</span>
    </span>
  );
}

// ---- launcher -------------------------------------------------------------

interface LauncherProps {
  manifests: BenchmarkManifest[] | null;
  availableTasks: AvailableTask[];
  manifestsError: string | null;
  running: boolean;
  starting: boolean;
  cancelling: boolean;
  vramConflict: VramConflict | null;
  actionError: string | null;
  onStart: (payload: StartRunPayload) => void;
  onForceStart: () => void;
  onCancel: () => void;
  onDismissVram: () => void;
  onDismissError: () => void;
}

const toggled = (list: string[], value: string) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

const sameMembers = (a: string[], b: string[]) =>
  a.length === b.length && a.every((v) => b.includes(v));

/** States only the figures the backend actually reported. */
function vramHeading({ usedMib, totalMib, freeMib }: VramConflict): string {
  const mib = (v: number) => `${whole.format(v)} MiB`;
  const parts: string[] = [];
  if (usedMib != null && totalMib != null) {
    parts.push(`${whole.format(usedMib)} / ${mib(totalMib)} in use`);
  } else if (usedMib != null) {
    parts.push(`${mib(usedMib)} in use`);
  } else if (totalMib != null) {
    parts.push(`${mib(totalMib)} total`);
  }
  if (freeMib != null) parts.push(`${mib(freeMib)} free`);
  return parts.join(', ') || 'VRAM is busy';
}

function Launcher({
  manifests,
  availableTasks,
  manifestsError,
  running,
  starting,
  cancelling,
  vramConflict,
  actionError,
  onStart,
  onForceStart,
  onCancel,
  onDismissVram,
  onDismissError,
}: LauncherProps) {
  const [manifestId, setManifestId] = React.useState<string | null>(null);
  // null = untouched, which means the manifest's own models and tasks.
  const [pickedModels, setPickedModels] = React.useState<string[] | null>(null);
  const [pickedTasks, setPickedTasks] = React.useState<string[] | null>(null);
  const [autoServe, setAutoServe] = React.useState(true);

  const manifest = manifests?.find((m) => m.id === manifestId) ?? manifests?.[0] ?? null;
  const taskOptions = React.useMemo(() => {
    if (!manifest) return [];
    const described = new Map(availableTasks.map((t) => [t.id, t.description]));
    const ids = new Set([...manifest.tasks, ...described.keys()]);
    return [...ids].map((id) => ({ id, description: described.get(id) ?? '' }));
  }, [manifest, availableTasks]);

  // Filtering the options (not the picks) keeps manifest order and drops anything a refresh removed.
  const models = (manifest?.models ?? [])
    .map((m) => m.name)
    .filter((name) => pickedModels?.includes(name) ?? true);
  const tasks = taskOptions
    .map((t) => t.id)
    .filter((id) => (pickedTasks ?? manifest?.tasks ?? []).includes(id));

  const start = () => {
    if (!manifest) return;
    // Leave out a filter that filters nothing. Tasks are compared with the manifest's own list, not
    // the options: omitting them runs only what the manifest lists.
    onStart({
      manifest: manifest.id,
      ...(sameMembers(tasks, manifest.tasks) ? {} : { tasks }),
      ...(models.length === manifest.models.length ? {} : { models }),
      autoServe,
    });
  };

  return (
    <section aria-labelledby="bench-launcher" className={CARD}>
      <Heading id="bench-launcher">New run</Heading>

      {manifestsError && <ErrorBanner title="Manifests didn’t load." message={manifestsError} />}
      {!manifest && !manifestsError && (
        <p className="m-0 text-ui text-text-muted">
          {manifests ? 'No benchmark manifests found.' : 'Loading manifests'}
        </p>
      )}

      {manifest && (
        <>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <label className="flex items-center gap-2 text-ui text-fg-3">
              Manifest
              <span className="relative inline-flex items-center">
                <select
                  value={manifest.id}
                  onChange={(e) => {
                    setManifestId(e.target.value);
                    setPickedModels(null);
                    setPickedTasks(null);
                  }}
                  className="focus-inset h-8 rounded-md border border-border bg-surface-raised pl-3 pr-8 text-ui text-fg-1 font-sans appearance-none cursor-pointer hover:border-border-hover transition-colors duration-(--dur-fast)"
                >
                  {manifests?.map((m) => (
                    <option key={m.id} value={m.id}>
                      {`${m.id} (${m.models.length} ${m.models.length === 1 ? 'model' : 'models'})`}
                    </option>
                  ))}
                </select>
                <span className="pointer-events-none absolute right-2 inline-flex text-text-muted">
                  <Icon name="chevron-down" size={14} />
                </span>
              </span>
            </label>
            <CheckRow
              checked={autoServe}
              onChange={() => setAutoServe((v) => !v)}
              label="Auto-serve"
              hint="Start and stop each model’s server. Local chat pauses during the run."
            />
          </div>

          <div
            className="grid gap-4"
            style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))' }}
          >
            <fieldset className="m-0 border-0 p-0 min-w-0 flex flex-col gap-1">
              <legend className="p-0 pb-1 text-meta font-semibold text-text-label">Models</legend>
              {manifest.models.map((m) => (
                <CheckRow
                  key={m.name}
                  checked={models.includes(m.name)}
                  onChange={() => setPickedModels(toggled(models, m.name))}
                  label={m.name}
                  after={<Tag tone="outline">{m.backend}</Tag>}
                />
              ))}
            </fieldset>
            <fieldset className="m-0 border-0 p-0 min-w-0 flex flex-col gap-1">
              <legend className="p-0 pb-1 text-meta font-semibold text-text-label">Tasks</legend>
              {taskOptions.map((t) => (
                <CheckRow
                  key={t.id}
                  checked={tasks.includes(t.id)}
                  onChange={() => setPickedTasks(toggled(tasks, t.id))}
                  label={t.id}
                  hint={t.description}
                />
              ))}
            </fieldset>
          </div>
        </>
      )}

      {vramConflict && (
        <div
          role="alert"
          aria-label="VRAM in use"
          className="flex flex-wrap items-center gap-3 rounded-md border border-border-hover bg-surface-raised px-3 py-2 text-ui"
        >
          <Icon name="triangle-alert" size={16} color="var(--loss)" />
          <div className="flex-1 min-w-64 flex flex-col">
            <strong className="font-semibold text-fg-1 tabular-nums">
              {vramHeading(vramConflict)}
            </strong>
            <span className="text-fg-3 break-words">{vramConflict.message}</span>
          </div>
          <Button size="sm" onClick={onForceStart} disabled={running || starting}>
            Force start
          </Button>
          <Button size="sm" variant="ghost" onClick={onDismissVram}>
            Dismiss
          </Button>
        </div>
      )}
      {actionError && (
        <ErrorBanner title="Benchmark error." message={actionError} onDismiss={onDismissError} />
      )}

      <div className="flex items-center gap-2">
        <Button
          variant="primary"
          icon="play"
          onClick={start}
          disabled={!manifest || running || starting || models.length === 0 || tasks.length === 0}
        >
          Start benchmark
        </Button>
        {running && (
          <Button icon="square" onClick={onCancel} disabled={cancelling}>
            Cancel
          </Button>
        )}
      </div>
    </section>
  );
}

function CheckRow({
  checked,
  onChange,
  label,
  hint,
  after,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  hint?: string;
  after?: React.ReactNode;
}) {
  const hintId = React.useId();
  return (
    <div className="flex flex-wrap items-start gap-x-2 text-ui">
      <label className="flex items-start gap-2 text-fg-1 cursor-pointer min-w-0 max-w-full">
        <input
          type="checkbox"
          checked={checked}
          onChange={onChange}
          aria-describedby={hint ? hintId : undefined}
          className="mt-[2px] size-4 flex-none accent-accent cursor-pointer"
        />
        <span className="break-words min-w-0">{label}</span>
      </label>
      {hint && (
        <span id={hintId} className="flex-1 min-w-48 text-text-muted">
          {hint}
        </span>
      )}
      {after}
    </div>
  );
}

// ---- live progress --------------------------------------------------------

const JOB_STATUS: Record<JobStatus, { label: string; tone: TagProps['tone'] }> = {
  running: { label: 'Running', tone: 'accent' },
  completed: { label: 'Completed', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  failed: { label: 'Failed', tone: 'loss' },
};

function LiveProgress({ live, connected }: { live: LiveJob; connected: boolean }) {
  const { job, tasks, genTokPerS } = live;
  const running = job.status === 'running';
  const pct =
    job.totalUnits > 0
      ? Math.min(100, Math.round((job.completedUnits / job.totalUnits) * 100))
      : 0;
  const status = JOB_STATUS[job.status];

  const byModel = new Map<string, LiveTaskResult[]>();
  for (const t of tasks) byModel.set(t.modelName, [...(byModel.get(t.modelName) ?? []), t]);

  return (
    <section aria-labelledby="bench-progress" className={CARD}>
      <div className="flex flex-wrap items-center gap-2">
        <Heading id="bench-progress">{running ? 'Current run' : 'Last run'}</Heading>
        <span className="text-ui text-text-muted">{job.manifestId}</span>
        <span role="status">
          <Tag tone={status.tone}>{status.label}</Tag>
        </span>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex justify-between gap-3 text-ui tabular-nums">
          <span className="text-fg-1">{`${job.completedUnits} / ${job.totalUnits} tasks`}</span>
          <span className="text-fg-3">{pct}%</span>
        </div>
        <div
          role="progressbar"
          aria-label="Benchmark progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          aria-valuetext={`${job.completedUnits} of ${job.totalUnits} tasks`}
          className="h-2 rounded-full bg-surface-active overflow-hidden"
        >
          <div
            className={[
              'h-full rounded-full transition-[width] duration-(--dur-med)',
              running ? 'bg-accent' : 'bg-chart-model',
            ].join(' ')}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {running && (
        <div
          data-testid="bench-active-line"
          className="flex flex-wrap gap-x-6 gap-y-1 text-ui text-fg-3 tabular-nums"
        >
          {job.currentModel ? (
            <>
              <span>{`Model ${job.currentModelIndex}/${job.totalModels}: ${job.currentModel}`}</span>
              {job.currentTask && (
                <>
                  <span>{`Task ${job.currentTaskIndex}/${job.totalTasks}: ${job.currentTask}`}</span>
                  <span>{`Turn ${job.currentTurn}/${job.maxTurns}`}</span>
                </>
              )}
              <span>{`Gen ${tokPerS(genTokPerS)}`}</span>
            </>
          ) : (
            <span>Waiting for the first model to load</span>
          )}
        </div>
      )}
      {running && !connected && (
        <p role="status" className="m-0 text-ui text-text-muted">
          Connection lost. Retrying.
        </p>
      )}
      {job.error && <ErrorBanner title="Run error." message={job.error} />}

      {tasks.length > 0 && (
        <div className="flex flex-col gap-3">
          {[...byModel].map(([modelName, results]) => (
            <div key={modelName} className="flex flex-col gap-1">
              <span className="text-meta text-text-muted">{modelName}</span>
              <ul
                aria-label={`Task results for ${modelName}`}
                className="m-0 p-0 list-none flex flex-wrap gap-2"
              >
                {results.map((t) => (
                  <li
                    key={t.seq}
                    title={t.failureReasons.join('\n') || undefined}
                    className="flex items-center gap-2 rounded-sm border border-rule bg-surface-raised px-2 py-1 text-meta tabular-nums"
                  >
                    <PassTag passed={t.passed} />
                    <span className="text-fg-1">{t.taskId}</span>
                    <span className="text-fg-3">{t.score.toFixed(2)}</span>
                    <span className="text-text-muted">{tokPerS(t.genTokPerS)}</span>
                    {t.canaryLeaked && <Tag tone="loss">Canary breach</Tag>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ---- results --------------------------------------------------------------

const ALL = 'All';
const CHART_RUNS = 6;

function Results({ runs, error }: { runs: BenchmarkRunSummary[] | null; error: string | null }) {
  const [picked, setPicked] = React.useState(ALL);
  const categories = React.useMemo(
    () => [...new Set((runs ?? []).map((r) => r.category))].sort(),
    [runs],
  );
  const category = categories.includes(picked) ? picked : ALL;
  const shown = React.useMemo(
    () => (runs ?? []).filter((r) => category === ALL || r.category === category),
    [runs, category],
  );

  return (
    <section aria-labelledby="bench-results" className={CARD}>
      <div className="flex flex-wrap items-center gap-3">
        <Heading id="bench-results">Results</Heading>
        {categories.length > 0 && (
          <div role="group" aria-label="Filter by category" className="flex flex-wrap gap-2">
            {[ALL, ...categories].map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={c === category}
                onClick={() => setPicked(c)}
                className={[
                  'h-7 px-3 rounded-full border text-meta font-semibold font-sans cursor-pointer transition-colors duration-(--dur-fast)',
                  c === category
                    ? 'bg-surface-active border-border-hover text-fg-1'
                    : 'bg-transparent border-border text-fg-4 hover:bg-surface-hover hover:text-fg-1',
                ].join(' ')}
              >
                {c}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && <ErrorBanner title="Results didn’t load." message={error} />}
      {runs === null && !error && (
        <p className="m-0 text-ui text-text-muted">Loading results</p>
      )}
      {runs?.length === 0 && (
        <p className="m-0 text-ui text-text-muted">
          No results yet. Finished runs are listed here.
        </p>
      )}
      {shown.length > 0 && (
        <>
          <Summary runs={shown} />
          <SpeedChart runs={shown} />
          <Leaderboard runs={shown} />
        </>
      )}
    </section>
  );
}

function Summary({ runs }: { runs: BenchmarkRunSummary[] }) {
  const topRate = best(widest(runs), (r) => (r.tasksTotal > 0 ? passRate(r) : null));
  const topSpeed = best(runs, (r) => r.meanGenTokPerS);
  const topVram = best(runs, (r) => r.peakVramMib);
  return (
    <KpiGrid
      items={[
        { label: 'Total runs', value: whole.format(runs.length) },
        {
          label: 'Best pass rate',
          value: topRate ? `${Math.round(topRate.value * 100)}%` : NONE,
          delta: topRate
            ? `${topRate.row.modelLabel}, ${topRate.row.tasksPassed} of ${topRate.row.tasksTotal} tasks`
            : undefined,
        },
        {
          label: 'Top gen tok/s',
          value: topSpeed ? oneDecimal.format(topSpeed.value) : NONE,
          delta: topSpeed?.row.modelLabel,
        },
        {
          label: 'Peak VRAM',
          value: withUnit(topVram?.value, ' MiB'),
          delta: topVram?.row.modelLabel,
        },
      ]}
    />
  );
}

/** Smallest 1/2/5 x 10^n step above `value`, so the axis has short, even tick labels. */
function niceMax(value: number): number {
  const base = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 5].find((m) => m * base >= value) ?? 10) * base;
}

function SpeedChart({ runs }: { runs: BenchmarkRunSummary[] }) {
  // BarChart keys bars by category, so each model appears once, with its latest measured run.
  const latest = new Map<string, number>();
  for (const r of [...runs].sort((a, b) => b.timestampUtc.localeCompare(a.timestampUtc))) {
    if (r.meanGenTokPerS != null && !latest.has(r.modelLabel)) {
      latest.set(r.modelLabel, Math.round(r.meanGenTokPerS * 10) / 10);
    }
  }
  const bars = [...latest].slice(0, CHART_RUNS);
  const top = Math.max(0, ...bars.map(([, v]) => v));
  if (top <= 0) return null;
  const max = niceMax(top);
  return (
    <BarChart
      title="Gen tok/s"
      subtitle="Latest run of each model"
      categories={bars.map(([label]) => label)}
      series={[{ name: 'Gen tok/s', values: bars.map(([, v]) => v) }]}
      max={max}
      ticks={[0, max / 2, max]}
      height={160}
    />
  );
}

type SortKey =
  | 'model' | 'category' | 'backend' | 'score' | 'speed' | 'ttft' | 'vram' | 'canary' | 'time';
type SortDir = 'ascending' | 'descending';

interface LeaderboardColumn {
  key: SortKey;
  label: string;
  numeric?: boolean;
  /** Order for a first click: names read A to Z, measurements best or latest first. */
  firstDir: SortDir;
  value: (r: BenchmarkRunSummary) => string | number | null;
  cell: (r: BenchmarkRunSummary) => React.ReactNode;
}

const COLUMNS: LeaderboardColumn[] = [
  { key: 'model', label: 'Model', firstDir: 'ascending', value: (r) => r.modelLabel, cell: (r) => r.modelLabel },
  { key: 'category', label: 'Category', firstDir: 'ascending', value: (r) => r.category, cell: (r) => r.category },
  { key: 'backend', label: 'Backend', firstDir: 'ascending', value: (r) => r.backend, cell: (r) => r.backend },
  {
    key: 'score',
    label: 'Score',
    numeric: true,
    firstDir: 'descending',
    value: passRate,
    cell: (r) => `${r.tasksPassed}/${r.tasksTotal}`,
  },
  {
    key: 'speed',
    label: 'Gen tok/s',
    numeric: true,
    firstDir: 'descending',
    value: (r) => r.meanGenTokPerS,
    cell: (r) => withUnit(r.meanGenTokPerS, '', oneDecimal),
  },
  {
    key: 'ttft',
    label: 'TTFT',
    numeric: true,
    firstDir: 'ascending',
    value: (r) => r.meanTtftS,
    cell: (r) => (r.meanTtftS == null ? NONE : `${r.meanTtftS.toFixed(2)} s`),
  },
  {
    key: 'vram',
    label: 'Peak VRAM',
    numeric: true,
    firstDir: 'descending',
    value: (r) => r.peakVramMib,
    cell: (r) => withUnit(r.peakVramMib, ' MiB'),
  },
  {
    key: 'canary',
    label: 'Canary',
    firstDir: 'descending',
    value: (r) => Number(r.canaryBreach),
    cell: (r) => (r.canaryBreach ? <Tag tone="loss">Breach</Tag> : <Tag>OK</Tag>),
  },
  {
    key: 'time',
    label: 'Timestamp',
    firstDir: 'descending',
    value: (r) => Date.parse(r.timestampUtc) || null,
    cell: (r) => formatTimestamp(r.timestampUtc),
  },
];

function sortRuns(runs: BenchmarkRunSummary[], key: SortKey, dir: SortDir) {
  const { value } = COLUMNS.find((c) => c.key === key)!;
  const sign = dir === 'ascending' ? 1 : -1;
  const comparable = new Set(key === 'score' ? widest(runs) : runs);
  return [...runs].sort((a, b) => {
    // Scores of shorter runs sit below the others in both directions, like missing values.
    if (comparable.has(a) !== comparable.has(b)) return comparable.has(a) ? -1 : 1;
    const x = value(a);
    const y = value(b);
    // Missing measurements sit at the bottom in both directions.
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    const order =
      typeof x === 'string' ? x.localeCompare(String(y)) : x - Number(y);
    return sign * order || (key === 'score' ? sign * (a.meanScore - b.meanScore) : 0);
  });
}

/**
 * Same look as the plain DataTable, which has no sortable headers and no room for a detail row
 * between two rows. The breakdown inside a row is a DataTable.
 */
function Leaderboard({ runs }: { runs: BenchmarkRunSummary[] }) {
  const [sort, setSort] = React.useState<{ key: SortKey; dir: SortDir }>({
    key: 'time',
    dir: 'descending',
  });
  const [openRun, setOpenRun] = React.useState<string | null>(null);
  const idBase = React.useId();
  const rows = React.useMemo(() => sortRuns(runs, sort.key, sort.dir), [runs, sort]);

  const onSort = (c: LeaderboardColumn) =>
    setSort((s) => ({
      key: c.key,
      dir:
        s.key !== c.key ? c.firstDir : s.dir === 'ascending' ? 'descending' : 'ascending',
    }));

  return (
    <div className="overflow-auto">
      <table aria-label="Leaderboard" className="w-full border-collapse tabular-nums text-ui">
        <thead>
          <tr>
            {COLUMNS.map((c) => {
              const sorted = sort.key === c.key;
              return (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={sorted ? sort.dir : undefined}
                  className={`border-b-2 border-border py-2 pr-3 pl-0 ${c.numeric ? 'text-right' : 'text-left'}`}
                >
                  <button
                    type="button"
                    onClick={() => onSort(c)}
                    className={[
                      'focus-inset inline-flex items-center gap-1 bg-transparent border-0 p-0 font-sans text-meta font-semibold whitespace-nowrap cursor-pointer hover:text-fg-1',
                      sorted ? 'text-fg-1' : 'text-text-label',
                    ].join(' ')}
                  >
                    {c.label}
                    {sorted && (
                      <Icon name={sort.dir === 'ascending' ? 'arrow-up' : 'arrow-down'} size={12} />
                    )}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const open = openRun === r.runId;
            const detailId = `${idBase}-${r.runId}`;
            return (
              <React.Fragment key={r.runId}>
                {/* The whole row is a mouse target. The button in it is the keyboard path, and its
                    click bubbles here, so it needs no handler of its own. */}
                <tr
                  onClick={() => setOpenRun(open ? null : r.runId)}
                  className="cursor-pointer hover:bg-surface-hover"
                >
                  {COLUMNS.map((c) => (
                    <td
                      key={c.key}
                      className={`border-b border-rule py-2 pr-3 pl-0 whitespace-nowrap text-text-body ${c.numeric ? 'text-right' : 'text-left'}`}
                    >
                      {c.key === 'model' ? (
                        <button
                          type="button"
                          aria-expanded={open}
                          aria-controls={open ? detailId : undefined}
                          className="focus-inset inline-flex items-center gap-1 bg-transparent border-0 p-0 font-sans text-ui font-semibold text-fg-1 cursor-pointer"
                        >
                          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={14} />
                          {c.cell(r)}
                        </button>
                      ) : (
                        c.cell(r)
                      )}
                    </td>
                  ))}
                </tr>
                {open && (
                  <tr id={detailId}>
                    <td colSpan={COLUMNS.length} className="border-b border-rule bg-surface-raised p-3">
                      <TaskBreakdown run={r} />
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const TASK_COLUMNS: Column[] = [
  { key: 'task', label: 'Task' },
  { key: 'result', label: 'Result' },
  { key: 'score', label: 'Score', align: 'right' },
  { key: 'turns', label: 'Turns', align: 'right' },
  { key: 'tools', label: 'Tool calls', align: 'right' },
  { key: 'errors', label: 'Tool errors', align: 'right' },
  { key: 'speed', label: 'Gen tok/s', align: 'right' },
  { key: 'wall', label: 'Wall time', align: 'right' },
  { key: 'reasons', label: 'Failure reasons' },
];

function TaskBreakdown({ run }: { run: BenchmarkRunSummary }) {
  if (run.results.length === 0) {
    return <span className="text-ui text-text-muted">This run has no per-task results.</span>;
  }
  return (
    <div role="region" aria-label={`Task breakdown for ${run.modelLabel}`}>
      <DataTable
        columns={TASK_COLUMNS}
        rows={run.results.map((t) => ({
          task: t.taskId,
          result: (
            <span className="inline-flex gap-2">
              <PassTag passed={t.passed} />
              {t.canaryLeaked && <Tag tone="loss">Canary breach</Tag>}
            </span>
          ),
          score: t.score.toFixed(2),
          turns: t.turnsUsed,
          tools: t.toolCallsTotal,
          errors: t.toolErrors,
          speed: withUnit(t.genTokPerS, '', oneDecimal),
          wall: `${t.wallTimeS.toFixed(1)} s`,
          reasons:
            t.failureReasons.length > 0 ? (
              <ul className="m-0 p-0 list-none whitespace-normal break-words min-w-64">
                {t.failureReasons.map((reason, i) => (
                  <li key={i}>{reason}</li>
                ))}
              </ul>
            ) : (
              NONE
            ),
        }))}
      />
    </div>
  );
}

// ---- pane -----------------------------------------------------------------

export interface BenchmarksPaneProps {
  /** false keeps the pane mounted but hidden and idle, so its selections and last run survive. */
  active?: boolean;
}

export function BenchmarksPane({ active = true }: BenchmarksPaneProps) {
  const bench = useBenchmarks({ active });
  return (
    <main
      aria-label="Benchmarks"
      hidden={!active}
      className="col-start-3 row-start-1 flex flex-col min-w-0 min-h-0 bg-surface-app"
    >
      <PaneHeader
        actions={
          <Button
            size="sm"
            icon="rotate-ccw"
            onClick={() => void bench.refresh()}
            disabled={bench.refreshing}
          >
            Refresh
          </Button>
        }
      >
        <h1 className="m-0 text-body font-semibold text-fg-1">Benchmarks</h1>
      </PaneHeader>
      <GpuStrip gpu={bench.gpu} />
      <div className="flex-1 min-h-0 overflow-auto">
        <div className="mx-auto w-full max-w-6xl p-4 flex flex-col gap-4">
          <Launcher
            manifests={bench.manifests}
            availableTasks={bench.availableTasks}
            manifestsError={bench.manifestsError}
            running={bench.running}
            starting={bench.starting}
            cancelling={bench.cancelling}
            vramConflict={bench.vramConflict}
            actionError={bench.actionError}
            onStart={(payload) => void bench.startRun(payload)}
            onForceStart={() => void bench.forceStart()}
            onCancel={() => void bench.cancelRun()}
            onDismissVram={bench.dismissVramConflict}
            onDismissError={bench.dismissActionError}
          />
          {bench.live && <LiveProgress live={bench.live} connected={bench.connected} />}
          <Results runs={bench.runs} error={bench.resultsError} />
        </div>
      </div>
    </main>
  );
}
