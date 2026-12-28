export const MAX_PHOTOS = 4;
export const MAX_RESULTS = 30;
export const PAGE_SIZE = 10;
export const MAX_PROFILE_BYTES = 12 * 1024;
export const MAX_UPLOAD_BYTES = 200_000;
export const MAX_NAME_LENGTH = 80;
export const MAX_ALIASES = 10;
export const DISPLAY_URL_PATTERN = /^(?:https?:\/\/)?[^\s/@?#<>]+\.[^\s/@?#<>.]+(?:[/?#][^\s<>]*)?$/iu;
export const ID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export const RESULT_CATEGORIES = {
  shopping: 'Shopping',
  videos: 'Videos',
  maps: 'Maps',
  'short-videos': 'Short videos',
  news: 'News',
  books: 'Books',
} as const;

export type ResultCategory = keyof typeof RESULT_CATEGORIES;

export function isResultCategory(value: unknown): value is ResultCategory {
  return typeof value === 'string' && Object.hasOwn(RESULT_CATEGORIES, value);
}

// Derive the destination from the visible address, including for older profiles.
export function resultDestination(address: string) {
  const text = address.trim();
  if (!DISPLAY_URL_PATTERN.test(text) || /[\\\p{Cc}\p{Cf}]/u.test(text)) return;
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text);
    const host = url.hostname.replace(/\.$/, '');
    if (url.username || url.password || !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i.test(host) ||
        /\.(example|invalid|test|local|localhost|internal|onion)$/i.test(host)) return;
    return url;
  } catch {
    return;
  }
}

const networks = new Map([
  ['instagram.com', 'Instagram'], ['linkedin.com', 'LinkedIn'], ['github.com', 'GitHub'],
  ['facebook.com', 'Facebook'], ['x.com', 'X'], ['twitter.com', 'X'], ['youtube.com', 'YouTube'],
  ['tiktok.com', 'TikTok'], ['threads.net', 'Threads'], ['bsky.app', 'Bluesky'],
]);

export function socialProfile(address: string) {
  const url = resultDestination(address);
  if (!url || url.pathname === '/') return;
  const network = networks.get(url.hostname.replace(/^(www|m)\./, ''));
  if (network) return { network, href: url.href };
}

export interface Result {
  thumbnail?: number;
  featured?: boolean;
  title: string;
  displayUrl: string;
  snippet: string;
  date?: string;
  category?: ResultCategory;
  url?: string;
  favicon?: string;
}

export interface PanelFact {
  label: string;
  value: string;
}

export interface Panel {
  title: string;
  subtitle?: string;
  description: string;
  source?: string;
  facts?: PanelFact[];
  socialLinks?: string[];
  relatedSearches?: string[];
  questions?: { question: string; answer: string }[];
  photoCredit?: string;
}

export interface Profile {
  results: Result[];
  panel?: Panel;
}

export type Lookup =
  | { status: 'published'; profile: Profile; hasPhoto: boolean; photoCount?: number; photoRevision?: number; canonicalName?: string }
  | { status: 'missing' | 'unavailable' };

export interface EditProfile {
  id: string;
  name: string;
  aliases?: string[];
  matchName?: true;
  revision: number;
  profile: Profile;
  photoCount?: number;
  photo?: 'pending' | 'approved';
}

export function normalizeName(name: string) {
  return name.toLowerCase().trim().replace(/\s+/gu, ' ');
}

export function searchTags(text: string, name: string) {
  return uniqueKeywords(Array.from(text.matchAll(/"([^"]*)"|[^\s,"]+/gu), match => match[1] ?? match[0]), name);
}

export function uniqueKeywords(values: string[], name: string) {
  const seen = new Set([phraseKey(name)]);
  const tags: string[] = [];
  for (const value of values) {
    const tag = normalizeName(value);
    const key = phraseKey(tag);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  return tags;
}

export function formatSearchTags(tags: string[]) {
  return tags.map(tag => /[\s,]/u.test(tag) ? '"' + tag + '"' : tag).join(' ');
}

// Keep word order and negation. Only simplify common question forms, articles and plurals.
export function phraseKey(phrase: string) {
  const clean = normalizeName(phrase).replace(/[?!.。！？]+$/u, '').trim();
  const words = clean
    .replace(/^(?:who is|what is|is it true that|is|are|do|does) /u, '')
    .replace(/\b(?:is|are|count as|qualify as|considered|a kind of|a type of)\b/gu, ' ')
    .split(/\s+/u)
    .filter(word => !['a', 'an', 'the'].includes(word))
    .map(word => word.replace(/^([a-z]{2,}(?:ch|sh|x))es$/u, '$1').replace(/^([a-z]{2,}[^sui])s$/u, '$1'));
  // A lone keyword is too broad to claim through a longer phrase.
  return words.length >= 2 && !words[0].startsWith('#') ? words.join(' ') : clean;
}

export function firstName(params: URLSearchParams) {
  return normalizeName(params.get('q') ?? '');
}

export function searchPath(name: string) {
  return '/search?' + new URLSearchParams({ q: normalizeName(name) });
}

export function profilePath(name: string) {
  return searchPath(name) + '&profile=1';
}

// Fixed decoration shared by every submission. The app does not read these values.
const SEARCH_URL_DECORATION = 'Rm4Lk2PxW9nV7eB5rQz8uYf3N0cJd6tHa4sXw1oGq9mCk2iLe7pD5yVb8Tj0xR' +
  's6Nf3ZuA9hQ2vE8mL0wK7bC4dX1pY5rJ9nTf6oGq3Ve8iH2uP7kWa0zD4sM1Bc' +
  'n5Qe0yJr8uL2xVh6Kf9aC3sTw7oPm1Dz4iB8gNe2Rk6qY0cH5vXj9Wl3pU7dFs' +
  'a1Lx8tB4Vq0oN6sJ3hYw5eR9uG2cZ7kDm6fP1vX4iU8nQ0rA3jC9bT2yW5zHe' +
  'p7M4dK2xQh9tA0iC6yR8vJ1nB5uZ3sF7eL0qW4gP9oD2cV6fN8kH1rX5aT3z';

export function searchSubmissionPath(query: string) {
  return '/search?' + new URLSearchParams({
    q: normalizeName(query),
    ctx: 'vN7wQ2aL8mJ4cR0x',
    oq: query.trim(),
    render: SEARCH_URL_DECORATION,
    view: 'all',
    sort: 'default',
    layout: 'results',
    filters: 'none',
  });
}

// Leave room for a 1 MB base64 photo alongside the standard profile payload.
export function requestLimit(path: string) {
  // Draft text may use four UTF-8 bytes per character, or contain escaped JSON.
  if (path === '/api/profile-draft') return 32 * 1024;
  return /^\/api\/profile(?:\/[a-f0-9-]{36})?$/.test(path) ? 1_350_000 : 16 * 1024;
}

export function validDisplayUrl(text: string) {
  if (!DISPLAY_URL_PATTERN.test(text) || text.includes('\\')) return false;
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text);
    return url.hostname.includes('.') && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function validSearchPhrase(name: string, limit = MAX_NAME_LENGTH) {
  return !name.startsWith('#') && name.length <= limit && /[\p{L}\p{N}]/u.test(name) && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(name);
}
