import { blockedText } from '../../packages/shared/moderation';
import type { Result, SearchResponse, WebView } from '../../packages/shared/profile';
import { ApiError } from './validation';
import type { Store } from './store';
import { tokenHash } from './auth';

type WebResults = Extract<SearchResponse, { status: 'web' }>;
const cachedWeb = new Map<string, { expires: number; results: Result[] }>();
const pendingWeb = new Map<string, Promise<Result[]>>();
let retryAfter = 0;
interface Page {
  key: string;
  title: string;
  description?: string;
  excerpt?: string;
  thumbnail?: { url: string; mimetype: string };
}

async function readJson<T>(url: URL, request: typeof fetch, options: RequestInit = {}): Promise<T> {
  const response = await request(url, {
    ...options,
    headers: { 'User-Agent': 'Googule/1.0 (https://googule.com/)', Accept: 'application/json', ...options.headers },
    redirect: 'error',
    signal: AbortSignal.timeout(5500),
  });
  if (response.status === 429 && url.hostname === 'api.tavily.com') {
    const seconds = Number(response.headers.get('retry-after')) || 60;
    retryAfter = Date.now() + seconds * 1000;
  }
  if (!response.ok) throw new Error('Search provider unavailable');
  return response.json() as Promise<T>;
}

async function pages(host: string, query: string, limit: number, request: typeof fetch) {
  const url = new URL('https://' + host + '/w/rest.php/v1/search/page');
  url.search = new URLSearchParams({ q: query, limit: String(limit) }).toString();
  const { pages } = await readJson<{ pages: Page[] }>(url, request);
  return pages.filter(page => page.title && page.key && !blockedText(page.title));
}

async function articles(host: string, query: string, limit: number, request: typeof fetch): Promise<Result[]> {
  const matches = await pages(host, query, limit, request);
  return matches.map(page => {
    const url = 'https://' + host + '/wiki/' + encodeURIComponent(page.key);
    const excerpt = page.excerpt?.replace(/<\/?span[^>]*>/g, '').replace(/&quot;/g, '"')
      .replace(/&#039;/g, "'").replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ');
    const snippet = page.description && page.description !== 'Topics referred to by the same term'
      ? page.description : excerpt || '';
    return { title: page.title, url, displayUrl: host + '/wiki/' + page.key, snippet: blockedText(snippet) ? '' : snippet };
  });
}

async function books(query: string, request: typeof fetch): Promise<Result[]> {
  const url = new URL('https://openlibrary.org/search.json');
  url.search = new URLSearchParams({ q: query, fields: 'key,title,author_name,first_publish_year', limit: '20' }).toString();
  const { docs } = await readJson<{ docs: {
    key: string; title: string; author_name?: string[]; first_publish_year?: number;
  }[] }>(url, request);
  return docs.filter(book => /^\/works\/OL\d+W$/.test(book.key) && book.title && !blockedText(book.title))
    .map(book => {
      const displayUrl = 'openlibrary.org' + book.key;
      const author = book.author_name?.slice(0, 3).join(', ');
      const snippet = [author, book.first_publish_year].filter(Boolean).join(' · ');
      return { title: book.title, displayUrl, url: 'https://' + displayUrl, snippet: blockedText(snippet) ? '' : snippet };
    });
}

async function images(query: string, request: typeof fetch) {
  const matches = await pages('commons.wikimedia.org', query, 24, request);
  return matches.flatMap(page => {
    const thumb = page.thumbnail;
    if (!page.key.startsWith('File:') || !thumb?.mimetype.startsWith('image/')) return [];
    const image = new URL(thumb.url, 'https://commons.wikimedia.org');
    if (image.protocol !== 'https:' || !['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(image.hostname)) return [];
    return [{
      title: page.title.slice(5),
      url: 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(page.key),
      thumb: image.href,
    }];
  });
}

async function tavilyResults(query: string, store: Store, request: typeof fetch): Promise<Result[]> {
  const key = process.env.TAVILY_API_KEY?.trim();
  const now = new Date();
  const period = now.toISOString().slice(0, key ? 7 : 10);
  const expires = key
    ? Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) / 1000
    : Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) / 1000;
  // Reserve a slot atomically across all Amplify instances before sending a request.
  if (!await store.rate('tavily:' + period, expires, key ? 1000 : 30)) return [];
  const url = new URL('https://api.tavily.com/search');
  const data = await readJson<{ results: { title: string; url: string; content?: string; favicon?: string }[] }>(
    url, request, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { Authorization: 'Bearer ' + key } : { 'X-Tavily-Access-Mode': 'keyless' }),
      },
      body: JSON.stringify({
        query, search_depth: 'basic', auto_parameters: false, max_results: 20,
        safe_search: true, include_favicon: true,
      }),
    },
  );
  return data.results.flatMap(item => {
    if (!item.title || !/^https?:\/\//i.test(item.url) || blockedText(item.title + ' ' + item.content)) return [];
    const destination = URL.parse(item.url);
    if (!destination || destination.username || destination.password || /^https?:\/\//i.test(item.title)) return [];
    const icon = item.favicon && URL.parse(item.favicon);
    const favicon = icon && icon.protocol === 'https:' && icon.host === destination.host && !icon.username && !icon.password
      ? icon.href : undefined;
    return [{
      title: item.title.trim(),
      snippet: item.content?.replace(/\s+/g, ' ').trim() ?? '',
      favicon,
      url: destination.href,
      displayUrl: destination.host + destination.pathname,
    }];
  });
}

function getWebLinks(query: string, store: Store, request: typeof fetch) {
  const id = tokenHash((process.env.TAVILY_API_KEY ? 'keyed:' : 'keyless:') + query);
  const cached = cachedWeb.get(id);
  if (cached && cached.expires > Date.now()) return Promise.resolve(cached.results);
  if (Date.now() < retryAfter) return Promise.resolve([]);
  const pending = pendingWeb.get(id);
  if (pending) return pending;
  const search = tavilyResults(query, store, request).then(results => {
    if (results.length) {
      if (cachedWeb.size >= 100) cachedWeb.delete(cachedWeb.keys().next().value!);
      cachedWeb.set(id, { results, expires: Date.now() + 10 * 60 * 1000 });
    }
    return results;
  }).finally(() => pendingWeb.delete(id));
  pendingWeb.set(id, search);
  return search;
}

function rankResults(query: string, web: Result[], references: Result[]) {
  const exact = references.filter(item => item.title.toLowerCase() === query);
  const ranked: Result[] = [];
  const deferred: Result[] = [];
  const seen = new Set<string>();
  const domains = new Set<string>();
  const meanings = /\b(?:meaning|definition|what does .+ mean)\b/i;
  const dictionaries = /(?:^|\.)(?:oxfordlearnersdictionaries|dictionary|merriam-webster|collinsdictionary|definitions)\.(?:com|net)$/;
  const preferred = web.filter(item => item.url && dictionaries.test(new URL(item.url).hostname));
  const titles = new Set<string>();
  let definitions = 0;
  for (const item of [...preferred, ...exact, ...web, ...references]) {
    if (!item.url || seen.has(item.url)) continue;
    seen.add(item.url);
    const host = new URL(item.url).hostname.replace(/^www\./, '');
    const title = item.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const definition = meanings.test(item.title);
    if (titles.has(title)) continue;
    titles.add(title);
    if (domains.has(host) || (definition && definitions >= 2)) {
      deferred.push(item);
      continue;
    }
    domains.add(host);
    if (definition) definitions++;
    ranked.push(item);
  }
  return [...ranked, ...deferred].slice(0, 20);
}

export async function searchWeb(query: string, view: WebView, store: Store, request = fetch): Promise<WebResults> {
  const response: WebResults = { status: 'web', view, results: [], images: [] };
  try {
    if (view === 'images') response.images = await images(query, request);
    else if (view === 'books') response.results = await books(query, request);
    else {
      const [web, ...sources] = await Promise.allSettled([
        getWebLinks(query, store, request),
        articles('en.wikipedia.org', query, 20, request),
        articles('en.wiktionary.org', query, 3, request),
      ]);
      const references = sources.flatMap(source => source.status === 'fulfilled' ? source.value : []);
      const links = web.status === 'fulfilled' ? web.value : [];
      if (!links.length) {
        const extra = await books(query, request).catch(() => []);
        const matches = extra.filter(item => item.title.toLowerCase().includes(query));
        references.splice(2, 0, ...matches.slice(0, 3));
      }
      response.results = rankResults(query, links, references);
      if (!response.results.length && sources.some(source => source.status === 'rejected')) {
        throw new Error('Incomplete search');
      }
    }
    return response;
  } catch {
    throw new ApiError(503, 'Web search is temporarily unavailable. Try again shortly.', 5);
  }
}
