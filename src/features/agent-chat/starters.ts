import type { AgentInfo } from './runtime/api.ts';

/** Up to four conversation starters, one per agent tool, so they match what it can really do. */
export function starterPrompts(agent: AgentInfo | null, max = 4): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of agent?.tools ?? []) {
    const words = t.label.split(/[_\-\s.]+/).filter(Boolean).join(' ').toLowerCase();
    if (!words || seen.has(words)) continue;
    seen.add(words);
    out.push(`Show me what you can do with ${words}.`);
    if (out.length === max) break;
  }
  return out;
}
