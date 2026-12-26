import { blockedText } from '../../packages/shared/moderation';
import type { Result, SearchResponse, WebView } from '../../packages/shared/profile';
import { ApiError } from './validation';
import type { Store } from './store';

type WebResults = Extract<SearchResponse, { status: 'web' }>;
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
    const snippet = page.description || excerpt || '';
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
  const data = await readJson<{ results: { title: string; url: string; content?: string }[] }>(
    url, request, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { Authorization: 'Bearer ' + key } : { 'X-Tavily-Access-Mode': 'keyless' }),
      },
      body: JSON.stringify({ query, search_depth: 'basic', auto_parameters: false, max_results: 20 }),
    },
  );
  return data.results.flatMap(item => {
    if (!item.title || !/^https?:\/\//i.test(item.url) || blockedText(item.title + ' ' + item.content)) return [];
    const destination = URL.parse(item.url);
    if (!destination || destination.username || destination.password) return [];
    return [{
      title: item.title,
      snippet: item.content?.slice(0, 360) ?? '',
      url: destination.href,
      displayUrl: destination.host + destination.pathname,
    }];
  });
}

export async function searchWeb(query: string, view: WebView, store: Store, request = fetch): Promise<WebResults> {
  const response: WebResults = { status: 'web', view, results: [], images: [] };
  try {
    if (view === 'images') response.images = await images(query, request);
    else if (view === 'books') response.results = await books(query, request);
    else {
      response.results = await tavilyResults(query, store, request).catch(() => []);
      if (response.results.length) return response;
      const sources = await Promise.allSettled([
        articles('en.wikipedia.org', query, 20, request),
        articles('en.wiktionary.org', query, 3, request),
      ]);
      for (const source of sources) {
        if (source.status === 'fulfilled') response.results.push(...source.value);
      }
      if (!response.results.length && sources.some(source => source.status === 'rejected')) {
        throw new Error('Incomplete search');
      }
    }
    return response;
  } catch {
    throw new ApiError(503, 'Web search is temporarily unavailable. Try again shortly.', 5);
  }
}
