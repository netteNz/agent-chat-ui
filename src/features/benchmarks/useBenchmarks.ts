import React from 'react';
import { ApiError } from '../agent-chat/runtime/api.ts';
import { benchmarksApi, subscribeBenchmark } from './api.ts';
import type {
  ActiveBenchmarkJob,
  BenchmarkEvent,
  BenchmarkManifest,
  BenchmarkRunSummary,
  GpuSample,
  GpuStatus,
  JobStatus,
  LiveJob,
  ManifestsResponse,
  StartRunPayload,
  VramConflict,
} from './types.ts';

const STATUS_POLL_MS = 5000;
/** While the stream's last GPU sample is younger than this, /status polling is redundant. */
const GPU_FRESH_MS = 10_000;

const GPU_UNAVAILABLE: GpuStatus = {
  available: false,
  vramUsedMib: null,
  vramTotalMib: null,
  vramFreeMib: null,
  gpuUtilPct: null,
  powerW: null,
  tempC: null,
};

const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// Number(null) is 0, which would report VRAM figures nobody measured.
const finite = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

const fromSample = (s: GpuSample): GpuStatus => ({
  available: true,
  vramUsedMib: s.vram_used_mib,
  vramTotalMib: s.vram_total_mib,
  vramFreeMib: s.vram_total_mib - s.vram_used_mib,
  gpuUtilPct: s.gpu_util_pct,
  powerW: s.power_w,
  tempC: s.temp_c,
});

/** Fold one run event into the live job. */
export function applyBenchmarkEvent(live: LiveJob, e: BenchmarkEvent): LiveJob {
  const job = { ...live.job, lastEventSeq: Math.max(live.job.lastEventSeq, e.seq) };
  // Replayed events are older than the snapshot, so they must not move its position backwards.
  const fresh = e.seq > live.snapshotSeq;
  switch (e.type) {
    case 'sweep_start':
      if (!fresh) return { ...live, job };
      return {
        ...live,
        job: {
          ...job,
          models: e.models,
          tasks: e.tasks,
          totalModels: e.total_models,
          totalTasks: e.total_tasks,
          totalUnits: e.total_models * e.total_tasks,
        },
      };
    case 'model_start':
      if (!fresh) return { ...live, job };
      return {
        ...live,
        genTokPerS: null,
        job: {
          ...job,
          currentModel: e.model_name,
          currentModelIndex: e.model_index,
          totalModels: e.total_models,
          currentTask: null,
          currentTaskIndex: 0,
          totalTasks: e.total_tasks,
          currentTurn: 0,
          maxTurns: 0,
        },
      };
    case 'task_start':
      if (!fresh) return { ...live, job };
      return {
        ...live,
        job: {
          ...job,
          currentModel: e.model_name,
          currentModelIndex: e.model_index,
          currentTask: e.task_id,
          currentTaskIndex: e.task_index,
          totalTasks: e.total_tasks,
          currentTurn: 0,
          maxTurns: e.max_turns,
        },
      };
    case 'turn_done':
      return {
        ...live,
        genTokPerS: e.gen_tok_per_s ?? live.genTokPerS,
        job: fresh ? { ...job, currentTurn: e.turn, maxTurns: e.max_turns } : job,
      };
    case 'task_done': {
      const tasks = [
        ...live.tasks,
        {
          seq: e.seq,
          modelName: e.model_name,
          taskId: e.task_id,
          passed: e.passed,
          score: e.score,
          genTokPerS: e.gen_tok_per_s,
          canaryLeaked: e.canary_leaked,
          failureReasons: e.failure_reasons ?? [],
        },
      ];
      return {
        ...live,
        tasks,
        genTokPerS: e.gen_tok_per_s ?? live.genTokPerS,
        // max: while replaying, the snapshot's count is ahead of the chips.
        job: { ...job, completedUnits: Math.max(job.completedUnits, tasks.length) },
      };
    }
    case 'sweep_done':
      return { ...live, job: { ...job, status: e.status, endedAt: e.ts } };
    case 'error': {
      const where = [e.model_name, e.task_id].filter(Boolean).join(', ');
      return { ...live, job: { ...job, error: where ? `${where}: ${e.message}` : e.message } };
    }
    default:
      return { ...live, job };
  }
}

function newJob(
  jobId: string,
  payload: StartRunPayload,
  manifest: BenchmarkManifest | undefined,
): ActiveBenchmarkJob {
  // An omitted filter means everything the manifest lists.
  const models = payload.models ?? manifest?.models.map((m) => m.name) ?? [];
  const tasks = payload.tasks ?? manifest?.tasks ?? [];
  return {
    jobId,
    manifestId: payload.manifest,
    status: 'running',
    startedAt: new Date().toISOString(),
    endedAt: null,
    models,
    tasks,
    currentModel: null,
    currentModelIndex: 0,
    totalModels: models.length,
    currentTask: null,
    currentTaskIndex: 0,
    totalTasks: tasks.length,
    currentTurn: 0,
    maxTurns: 0,
    completedUnits: 0,
    totalUnits: models.length * tasks.length,
    lastEventSeq: 0,
    error: null,
  };
}

/**
 * Data and actions for the Benchmarks pane. While `active` is false nothing is fetched or
 * streamed, but state is kept: reopening the pane resumes a running job from its last event.
 */
export function useBenchmarks({ active }: { active: boolean }) {
  const [gpu, setGpu] = React.useState<GpuStatus | null>(null);
  const [catalog, setCatalog] = React.useState<ManifestsResponse | null>(null);
  const [manifestsError, setManifestsError] = React.useState<string | null>(null);
  const [runs, setRuns] = React.useState<BenchmarkRunSummary[] | null>(null);
  const [resultsError, setResultsError] = React.useState<string | null>(null);
  const [live, setLive] = React.useState<LiveJob | null>(null);
  const [connected, setConnected] = React.useState(true);
  const [starting, setStarting] = React.useState(false);
  const [cancelling, setCancelling] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const [vramConflict, setVramConflict] = React.useState<VramConflict | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const liveRef = React.useRef(live);
  liveRef.current = live;
  const gpuTickAt = React.useRef(0);
  // Jobs this browser has seen end. A slow or lagging /status may still call them running.
  const endedJobs = React.useRef(new Set<string>());
  const cursor = React.useRef({ jobId: '', seq: 0 });
  // Only the latest request of each kind may apply its response.
  const statusReq = React.useRef(0);
  const resultsReq = React.useRef(0);

  const refreshStatus = React.useCallback(async () => {
    const req = ++statusReq.current;
    const streamIsFresher = () => Date.now() - gpuTickAt.current < GPU_FRESH_MS;
    try {
      const status = await benchmarksApi.status();
      if (req !== statusReq.current) return;
      if (!streamIsFresher()) setGpu(status.gpu ?? GPU_UNAVAILABLE);
      const job = status.activeJob;
      if (!job || endedJobs.current.has(job.jobId)) return;
      setLive((prev) => {
        if (prev?.job.status === 'running') return prev; // its stream is the better source
        if (prev?.job.jobId === job.jobId && prev.job.status === job.status) return prev;
        return { job, snapshotSeq: job.lastEventSeq, tasks: [], genTokPerS: null };
      });
    } catch {
      // Old readings must not pass for live ones.
      if (req === statusReq.current && !streamIsFresher()) setGpu(GPU_UNAVAILABLE);
    }
  }, []);

  const refreshResults = React.useCallback(async () => {
    const req = ++resultsReq.current;
    try {
      const list = await benchmarksApi.results();
      if (req !== resultsReq.current) return;
      setRuns(list);
      setResultsError(null);
    } catch (e) {
      if (req === resultsReq.current) setResultsError(errMsg(e));
    }
  }, []);

  const refreshManifests = React.useCallback(async () => {
    try {
      setCatalog(await benchmarksApi.manifests());
      setManifestsError(null);
    } catch (e) {
      setManifestsError(errMsg(e));
    }
  }, []);

  const refresh = React.useCallback(async () => {
    setRefreshing(true);
    await Promise.all([refreshStatus(), refreshResults(), refreshManifests()]);
    setRefreshing(false);
  }, [refreshStatus, refreshResults, refreshManifests]);

  /** Close out a job, unless it already has a final status, and pick up what it produced. */
  const settle = React.useCallback(
    (jobId: string, status: JobStatus, error?: string | null) => {
      endedJobs.current.add(jobId);
      gpuTickAt.current = 0;
      setLive((prev) =>
        prev?.job.jobId === jobId && prev.job.status === 'running'
          ? {
              ...prev,
              job: {
                ...prev.job,
                status,
                endedAt: new Date().toISOString(),
                error: prev.job.error ?? error ?? null,
              },
            }
          : prev,
      );
      void refreshResults();
      void refreshStatus();
    },
    [refreshResults, refreshStatus],
  );

  React.useEffect(() => {
    if (!active) return;
    void refresh();
    const id = setInterval(() => {
      if (Date.now() - gpuTickAt.current >= GPU_FRESH_MS) void refreshStatus();
    }, STATUS_POLL_MS);
    return () => clearInterval(id);
  }, [active, refresh, refreshStatus]);

  const streamJobId = active && live?.job.status === 'running' ? live.job.jobId : null;
  React.useEffect(() => {
    if (!streamJobId) return;
    // A job adopted from /status replays from the start: that is what rebuilds its task chips.
    if (cursor.current.jobId !== streamJobId) cursor.current = { jobId: streamJobId, seq: 0 };
    setConnected(true);
    return subscribeBenchmark({
      jobId: streamJobId,
      afterSeq: cursor.current.seq,
      onEvent: (e) => {
        cursor.current.seq = e.seq;
        setLive((prev) =>
          prev?.job.jobId === streamJobId ? applyBenchmarkEvent(prev, e) : prev,
        );
        const sample = e.type === 'gpu_tick' || e.type === 'turn_done' ? e.gpu : null;
        if (sample && e.seq > (liveRef.current?.snapshotSeq ?? 0)) {
          gpuTickAt.current = Date.now();
          setGpu(fromSample(sample));
        }
        if (e.type === 'sweep_done') settle(streamJobId, e.status);
      },
      onEnd: () => {
        // The log ended with no sweep_done (the process was killed): ask how the job ended.
        void benchmarksApi
          .status()
          .then((s) => (s.activeJob?.jobId === streamJobId ? s.activeJob : null))
          .catch(() => null)
          .then((job) =>
            job && job.status !== 'running'
              ? settle(streamJobId, job.status, job.error)
              : settle(streamJobId, 'failed', 'The run ended without a final report.'),
          );
      },
      onLost: (err) =>
        settle(streamJobId, 'failed', `Lost track of this run: ${err.message}`),
      onConnection: setConnected,
    });
  }, [streamJobId, settle]);

  const startRun = React.useCallback(
    async (payload: StartRunPayload) => {
      setStarting(true);
      setActionError(null);
      setVramConflict(null);
      try {
        const { jobId } = await benchmarksApi.start(payload);
        setLive((prev) =>
          prev?.job.jobId === jobId // a /status poll got there first
            ? prev
            : {
                job: newJob(
                  jobId,
                  payload,
                  catalog?.manifests.find((m) => m.id === payload.manifest),
                ),
                snapshotSeq: 0,
                tasks: [],
                genTokPerS: null,
              },
        );
      } catch (e) {
        const body = e instanceof ApiError && e.status === 409 ? e.body : undefined;
        if (body?.code === 'vram_busy') {
          setVramConflict({
            usedMib: finite(body.usedMib),
            totalMib: finite(body.totalMib),
            freeMib: finite(body.freeMib),
            message: errMsg(e),
            pendingPayload: payload,
          });
        } else {
          setActionError(errMsg(e));
          // Someone else's run is in the way: show it.
          if (body?.code === 'job_already_running') void refreshStatus();
        }
      } finally {
        setStarting(false);
      }
    },
    [catalog, refreshStatus],
  );

  const forceStart = React.useCallback(async () => {
    if (vramConflict) await startRun({ ...vramConflict.pendingPayload, force: true });
  }, [vramConflict, startRun]);

  const cancelRun = React.useCallback(async () => {
    const job = liveRef.current?.job;
    if (job?.status !== 'running') return;
    setCancelling(true);
    setActionError(null);
    try {
      // The answer is the job's final status: `completed` if it ended first, or still `running` if
      // the process is slow to die, in which case the stream delivers the end.
      const { status } = await benchmarksApi.cancel(job.jobId);
      if (status !== 'running') settle(job.jobId, status);
    } catch (e) {
      setActionError(`The run wasn’t cancelled: ${errMsg(e)}`);
    } finally {
      setCancelling(false);
    }
  }, [settle]);

  return {
    gpu,
    manifests: catalog?.manifests ?? null,
    availableTasks: catalog?.availableTasks ?? [],
    manifestsError,
    runs,
    resultsError,
    live,
    running: live?.job.status === 'running',
    connected,
    starting,
    cancelling,
    refreshing,
    vramConflict,
    actionError,
    refresh,
    startRun,
    forceStart,
    cancelRun,
    dismissVramConflict: () => setVramConflict(null),
    dismissActionError: () => setActionError(null),
  };
}
