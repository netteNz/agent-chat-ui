/** Wire types for `/api/benchmarks/*`. REST bodies are camelCase; run events are snake_case. */

export type BenchmarkBackend = 'openai' | 'ollama' | 'llama';
export type JobStatus = 'running' | 'completed' | 'cancelled' | 'failed';

export interface GpuStatus {
  available: boolean;
  vramUsedMib: number | null;
  vramTotalMib: number | null;
  vramFreeMib: number | null;
  gpuUtilPct: number | null;
  powerW: number | null;
  tempC: number | null;
}

export interface ActiveBenchmarkJob {
  jobId: string;
  manifestId: string;
  status: JobStatus;
  startedAt: string;
  endedAt: string | null;
  models: string[];
  tasks: string[];
  currentModel: string | null;
  /** 1-based, like the harness; 0 until the first model starts. */
  currentModelIndex: number;
  totalModels: number;
  currentTask: string | null;
  /** 1-based within the current model; 0 until its first task starts. */
  currentTaskIndex: number;
  totalTasks: number;
  currentTurn: number;
  maxTurns: number;
  completedUnits: number;
  totalUnits: number;
  lastEventSeq: number;
  error: string | null;
}

export interface BenchmarkStatusResponse {
  enabled: boolean;
  activeJob: ActiveBenchmarkJob | null;
  gpu: GpuStatus;
}

export interface ManifestModel {
  name: string;
  model: string;
  backend: BenchmarkBackend;
}

export interface BenchmarkManifest {
  id: string;
  filename: string;
  outputDir: string;
  tasks: string[];
  models: ManifestModel[];
}

export interface AvailableTask {
  id: string;
  description: string;
}

export interface ManifestsResponse {
  manifests: BenchmarkManifest[];
  availableTasks: AvailableTask[];
}

export interface BenchmarkTaskResult {
  taskId: string;
  passed: boolean;
  score: number;
  turnsUsed: number;
  toolCallsTotal: number;
  toolErrors: number;
  genTokPerS: number | null;
  wallTimeS: number;
  canaryLeaked: boolean;
  failureReasons: string[];
}

export interface BenchmarkRunSummary {
  runId: string;
  category: string;
  timestampUtc: string;
  modelLabel: string;
  modelId: string;
  backend: BenchmarkBackend;
  tasksPassed: number;
  tasksTotal: number;
  meanScore: number;
  meanTtftS: number | null;
  meanGenTokPerS: number | null;
  meanPromptTokPerS: number | null;
  peakVramMib: number | null;
  peakGpuUtilPct: number | null;
  totalToolCalls: number;
  totalToolErrors: number;
  totalWallTimeS: number;
  canaryBreach: boolean;
  results: BenchmarkTaskResult[];
}

export interface StartRunPayload {
  manifest: string;
  tasks?: string[];
  /** Manifest model `name`s, not model ids: the harness filters on the exact name. */
  models?: string[];
  autoServe?: boolean;
  force?: boolean;
}

export interface VramConflict {
  /** null when the backend couldn't read the figure. */
  usedMib: number | null;
  totalMib: number | null;
  freeMib: number | null;
  message: string;
  /** Re-sent unchanged, plus `force: true`, when the user overrides. */
  pendingPayload: StartRunPayload;
}

// ---- run events -----------------------------------------------------------

export interface GpuSample {
  vram_used_mib: number;
  vram_total_mib: number;
  gpu_util_pct: number;
  power_w: number | null;
  temp_c: number | null;
}

interface EventBase {
  seq: number;
  ts: string;
}

export type BenchmarkEvent = EventBase &
  (
    | {
        type: 'sweep_start';
        sweep_id: string;
        models: string[];
        tasks: string[];
        total_models: number;
        /** Per model, so the sweep has total_models * total_tasks units. */
        total_tasks: number;
      }
    | {
        type: 'model_start';
        model_index: number;
        total_models: number;
        model_name: string;
        model_id: string;
        backend: BenchmarkBackend;
        total_tasks: number;
      }
    | {
        type: 'task_start';
        model_index: number;
        model_name: string;
        task_index: number;
        total_tasks: number;
        task_id: string;
        max_turns: number;
      }
    | {
        type: 'turn_done';
        model_index: number;
        model_name: string;
        task_index: number;
        task_id: string;
        turn: number;
        max_turns: number;
        tool_calls: number;
        gen_tok_per_s: number | null;
        ttft_s: number | null;
        gpu: GpuSample | null;
      }
    | {
        type: 'task_done';
        model_index: number;
        model_name: string;
        task_index: number;
        task_id: string;
        passed: boolean;
        score: number;
        turns_used: number;
        tool_calls: number;
        tool_errors: number;
        gen_tok_per_s: number | null;
        wall_time_s: number;
        canary_leaked: boolean;
        failure_reasons: string[];
      }
    | {
        type: 'model_done';
        model_index: number;
        total_models: number;
        model_name: string;
        tasks_passed: number;
        tasks_total: number;
        mean_score: number;
        mean_gen_tok_per_s: number | null;
        peak_vram_mib: number | null;
        wall_time_s: number;
        report_json: string;
        report_md: string;
      }
    | { type: 'gpu_tick'; gpu: GpuSample }
    | {
        type: 'sweep_done';
        sweep_id: string;
        status: Exclude<JobStatus, 'running'>;
        leaderboard_json: string | null;
        leaderboard_md: string | null;
        wall_time_s: number;
      }
    | { type: 'error'; message: string; model_name: string | null; task_id: string | null }
  );

export type BenchmarkEventType = BenchmarkEvent['type'];

/** One finished task in the live panel. */
export interface LiveTaskResult {
  seq: number;
  modelName: string;
  taskId: string;
  passed: boolean;
  score: number;
  genTokPerS: number | null;
  canaryLeaked: boolean;
  failureReasons: string[];
}

export interface LiveJob {
  job: ActiveBenchmarkJob;
  /**
   * `lastEventSeq` of the /status snapshot this job was adopted from (0 when started here).
   * Events up to it are replayed only to rebuild the task chips; the snapshot already counts them.
   */
  snapshotSeq: number;
  tasks: LiveTaskResult[];
  genTokPerS: number | null;
}
