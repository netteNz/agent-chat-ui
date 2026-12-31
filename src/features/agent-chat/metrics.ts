import type { AgentTurn } from './types.ts';

/**
 * Decode speed of a turn in tok/s, or undefined when it can't be known.
 *
 * With decode times: all output (reasoning included) over all decode time, counting only rounds
 * that report both, so tool runs and approval waits between rounds don't count.
 *
 * Without them (Foundry): only a single-round turn with no tools can be timed from our own stamps,
 * from the first reasoning or text delta to the end. Anything else would fold tool time in.
 */
export function turnSpeed(turn: AgentTurn): number | undefined {
  let output = 0;
  let ms = 0;
  for (const { usage } of turn.rounds) {
    if (!usage?.genMs || usage.genMs <= 0) continue;
    output += usage.output;
    ms += usage.genMs;
  }
  if (ms > 0) return output > 0 ? (output / ms) * 1000 : undefined;

  const usage = turn.rounds[0]?.usage;
  if (turn.rounds.length !== 1 || !usage || usage.output <= 0) return undefined;
  if (turn.tools.length > 0 || turn.approvals.length > 0) return undefined;
  if (turn.status !== 'completed' && turn.status !== 'incomplete') return undefined;
  const firsts = [turn.reasoning.startedAt, turn.textStartedAt].filter((v) => v != null);
  if (firsts.length === 0 || turn.endedAt == null) return undefined;
  const seconds = turn.endedAt - Math.min(...firsts);
  return seconds > 0.05 ? usage.output / seconds : undefined;
}

/** What the model is holding now: the last round's prompt plus its output. */
export function contextUsed(turn: AgentTurn): number | undefined {
  const usage = turn.rounds[turn.rounds.length - 1]?.usage;
  return usage ? usage.input + usage.output : undefined;
}

export const fmtSpeed = (v: number | undefined): string => (v == null ? '—' : v.toFixed(1));

export const fmtMs = (ms: number | undefined): string =>
  ms == null ? '—' : ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
