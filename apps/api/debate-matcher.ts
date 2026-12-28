import type { DebateAI } from './debate-ai';
import type { DebateEntry } from './store';
import { tokenHash } from './auth';

type Match = { id: string; relation: Exclude<Awaited<ReturnType<DebateAI['matches']>>, false> };

async function classify(ai: DebateAI, entries: DebateEntry[], query: string): Promise<Match | undefined> {
  if (ai.select && entries.length > 1) {
    const words = new Set(query.match(/[\p{L}\p{N}]+/gu));
    const ranked = entries.map(entry => ({ entry, score:
      (entry.topic.match(/[\p{L}\p{N}]+/gu) ?? []).filter(word => words.has(word)).length,
    })).sort((a, b) => b.score - a.score).slice(0, 40);
    const choice = await ai.select(ranked.map(item => item.entry.topic), query);
    if (choice && ranked[choice.index]) return { id: ranked[choice.index].entry.id, relation: choice.relation };
    return;
  }
  for (const entry of entries) {
    const relation = await ai.matches(entry.topic, query);
    if (relation) return { id: entry.id, relation };
  }
}

// Cache only a classification. The caller still checks the live publication before serving it.
export function debateMatcher(ai: DebateAI, now: () => number) {
  const cache = new Map<string, { expires: number; value: Promise<Match | undefined> }>();
  return (entries: DebateEntry[], query: string) => {
    const key = tokenHash(JSON.stringify([query, entries.map(entry => entry.id)]));
    const previous = cache.get(key);
    if (previous && previous.expires > now()) return previous.value;
    const value = classify(ai, entries, query).catch(error => {
      if (cache.get(key)?.value === value) cache.delete(key);
      throw error;
    });
    if (cache.size >= 256) cache.delete(cache.keys().next().value!);
    cache.set(key, { value, expires: now() + 60_000 });
    return value;
  };
}
