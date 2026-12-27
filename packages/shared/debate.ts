import { normalizeName, type Lookup, type Result } from './profile';

export const DEBATE_DURATION = 24 * 60 * 60 * 1000;
export const STORIES_PER_PAGE = 6;
export const MAX_QUERY_LENGTH = 256;
export type Side = 'yes' | 'no';

export interface Argument {
  opening: string;
  points: string[];
  stories?: { title: string; snippet: string; question?: string }[];
}

export interface Debate extends Argument {
  id: string;
  topic: string;
  side: Side;
  expiresAt: number;
}

export type SearchResponse = Lookup
  | { status: 'debate'; debate: Debate }
  | { status: 'debate-inactive' }
  | { status: 'web'; results: Result[] };

export function debateCommand(value: string) {
  const match = /^set\s*:\s*(yes|no)(?:\s+|$)(.*)$/u.exec(normalizeName(value));
  return match ? { side: match[1] as Side, topic: match[2] } : undefined;
}

export function debatePath(id: string) {
  return '/search?debate=' + encodeURIComponent(id);
}
