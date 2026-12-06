import type { AgentInfo } from './runtime/api.ts';

/**
 * Up to four conversation starters, one per agent tool, so they match what it can really do.
 * Each is an open sentence stem ("Use vault search to ") that the user finishes: AgentInfo carries
 * only tool labels, so a complete prompt would have to invent intent we don't know.
 */
export function starterPrompts(agent: AgentInfo | null, max = 4): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of agent?.tools ?? []) {
    const words = t.label.split(/[_\-\s.]+/).filter(Boolean).join(' ').toLowerCase();
    if (!words || seen.has(words)) continue;
    seen.add(words);
    out.push(`Use ${words} to `);
    if (out.length === max) break;
  }
  return out;
}
