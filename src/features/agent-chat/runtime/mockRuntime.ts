import type { ToolCall } from '../../../components/chat/ToolCallGroup.tsx';
import type { AnswerBlock, RichTextPart } from '../types.ts';
import type { AgentRuntime, AgentStreamEvent, RunTurnInput } from './adapter.ts';
import { SQL_SLIP, pParts } from './seedData.ts';

interface ScriptStepTool extends ToolCall {
  delayMs: number;
  artifactVersion?: number;
}

interface ScriptScenario {
  thinkingDuration: string;
  meta: string;
  thinkingText: string;
  tools: ScriptStepTool[];
  blocks: AnswerBlock[];
}

const SCENARIOS: Record<'drill' | 'report', ScriptScenario> = {
  drill: {
    thinkingDuration: '3s',
    meta: '5.2s · 6.1k tokens',
    thinkingText:
      'Filter fct_pipeline to EMEA Mid-Market renewals whose close date moved from September into October. Join dim_accounts for country, then check order-form status to see which renewals are signed.',
    tools: [
      {
        id: 'r1',
        name: 'run_sql',
        target: 'fct_pipeline ⋈ dim_accounts',
        summary: '9 rows · 3.1 MB',
        duration: '1.4s',
        delayMs: 1500,
        input: SQL_SLIP,
        output: '9 rows → result_8a01',
      },
      {
        id: 'r2',
        name: 'update_artifact',
        target: 'Dashboard draft',
        summary: 'v3',
        duration: '0.8s',
        delayMs: 900,
        artifactVersion: 3,
        input:
          '{\n  "artifact": "artifact_e3q",\n  "add": { "type": "table", "title": "Slipped renewals" }\n}',
        output: 'artifact_e3q · version 3',
      },
    ],
    blocks: [
      {
        type: 'p',
        parts: pParts(
          'The nine slipped renewals total ',
          { b: '$2.6M' },
          ' across seven DACH accounts. Six already have signed order forms dated October 1–8, so ',
          { b: '$2.2M will land in Q4' },
          '.',
        ),
      },
      {
        type: 'p',
        parts: pParts(
          'The remaining ',
          { b: '$0.4M' },
          ' (two accounts) has no signed paperwork yet. I’d treat it as at risk until the order forms come back.',
        ),
      },
      {
        type: 'artifact',
        target: 'dash',
        title: 'EMEA Q3 revenue review',
        kind: 'Dashboard draft',
        meta: 'Added “Slipped renewals” · v3',
      },
    ],
  },
  report: {
    thinkingDuration: '4s',
    meta: '4.8s · 7.9k tokens',
    thinkingText:
      'Summarise the Q3 findings for a CFO: lead with the headline number, quantify the three drivers, and separate timing effects from real losses. Pull metric definitions so the terms match finance reporting.',
    tools: [
      {
        id: 'r1',
        name: 'read_file',
        target: 'metric_definitions.md',
        summary: '4 KB',
        duration: '0.5s',
        delayMs: 800,
        input: '{ "file": "metric_definitions.md" }',
        output: 'Revenue, NRR, Churn, Slippage — 4 definitions',
      },
      {
        id: 'r2',
        name: 'create_artifact',
        target: 'Written report',
        summary: '3 min read',
        duration: '1.6s',
        delayMs: 1500,
        input:
          '{\n  "type": "report",\n  "title": "EMEA Q3 revenue: what changed and why"\n}',
        output: 'artifact_r7k · version 1',
      },
    ],
    blocks: [
      {
        type: 'p',
        parts: pParts(
          'I drafted a one-page report for CFO review. It leads with the ',
          { b: '8.4% QoQ decline' },
          ', then separates timing (',
          { b: '$2.6M slippage' },
          ') from real losses (',
          { b: '$0.9M churn' },
          ') and FX.',
        ),
      },
      {
        type: 'artifact',
        target: 'report',
        title: 'EMEA Q3 revenue: what changed and why',
        kind: 'Report draft',
        meta: '3 min read · v1',
      },
    ],
  },
};

interface TokenSlice {
  text: string;
  bold?: boolean;
}

function mergeTokenSlices(tokens: TokenSlice[]): RichTextPart[] {
  const out: RichTextPart[] = [];
  for (const tok of tokens) {
    const prev = out[out.length - 1];
    if (prev && Boolean(prev.bold) === Boolean(tok.bold)) {
      prev.text += tok.text;
    } else {
      out.push({ text: tok.text, bold: tok.bold });
    }
  }
  return out;
}

/**
 * Resolves after `ms` or immediately when `signal` aborts, removing listeners
 * so cancelled runs leave no dangling timers.
 */
function abortableWait(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  if (ms <= 0) return Promise.resolve(true);

  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export interface MockRuntimeOptions {
  /** Scales streaming timings (useful for deterministic fast tests). */
  speedMultiplier?: number;
}

export function createMockRuntime(
  options: MockRuntimeOptions = {},
): AgentRuntime {
  const scale = options.speedMultiplier ?? 1;
  const stepMs = (baseMs: number) => Math.round(baseMs * scale);

  return {
    async *runTurn({ prompt, signal }: RunTurnInput): AsyncIterable<AgentStreamEvent> {
      const scenario = /report|cfo|write|summar/i.test(prompt)
        ? SCENARIOS.report
        : SCENARIOS.drill;

      // 1. Stream reasoning words
      const words = scenario.thinkingText.split(' ');
      for (let i = 1; i <= words.length; i++) {
        if (!(await abortableWait(stepMs(32), signal))) return;
        yield { type: 'thinking_delta', text: words.slice(0, i).join(' ') };
      }
      if (!(await abortableWait(stepMs(300), signal))) return;
      yield { type: 'thinking_done', duration: scenario.thinkingDuration };

      // 2. Run tool calls sequentially
      for (const tool of scenario.tools) {
        const toolId = `${tool.id ?? tool.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        yield {
          type: 'tool_start',
          tool: {
            id: toolId,
            name: tool.name,
            target: tool.target,
            summary: tool.summary,
            duration: tool.duration,
            status: 'running',
            input: tool.input,
            output: tool.output,
          },
        };
        if (!(await abortableWait(stepMs(tool.delayMs), signal))) return;
        yield {
          type: 'tool_done',
          toolId,
          artifactVersion: tool.artifactVersion,
        };
        if (!(await abortableWait(stepMs(200), signal))) return;
      }

      // 3. Stream answer blocks word-by-word for paragraphs
      let blockIndex = 0;
      for (const block of scenario.blocks) {
        if (block.type !== 'p') {
          yield { type: 'block_start', block };
          blockIndex++;
          if (!(await abortableWait(stepMs(250), signal))) return;
          continue;
        }

        const tokens: TokenSlice[] = block.parts.flatMap((pt) =>
          pt.text
            .split(/(\s+)/)
            .filter(Boolean)
            .map((chunk) => ({ text: chunk, bold: pt.bold })),
        );

        yield { type: 'block_start', block: { type: 'p', parts: [] } };
        for (let i = 2; i <= tokens.length + 1; i += 2) {
          if (!(await abortableWait(stepMs(30), signal))) return;
          yield {
            type: 'block_update',
            blockIndex,
            block: { type: 'p', parts: mergeTokenSlices(tokens.slice(0, i)) },
          };
        }
        blockIndex++;
        if (!(await abortableWait(stepMs(120), signal))) return;
      }

      yield { type: 'done', meta: scenario.meta };
    },
  };
}

export const defaultMockRuntime = createMockRuntime();
