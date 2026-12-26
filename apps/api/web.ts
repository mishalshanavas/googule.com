import type { Panel, Result } from '../../packages/shared/profile';

export interface WebLookup {
  results: Result[];
  panel?: Panel;
  photo?: string;
}

export type WebSearch = (name: string) => Promise<WebLookup>;

const UA = 'Googule/1.0 (parody search; https://googule.com)';
const TIMEOUT_MS = 2200;

function text(value: string) {
  return value
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function httpsUrl(value: unknown) {
  if (typeof value !== 'string') return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return url.toString();
  } catch {}
}

function displayUrl(url: string) {
  const parsed = new URL(url);
  return parsed.hostname.replace(/^www\./, '') + parsed.pathname.replace(/\/$/, '');
}

function usefulUrl(url: string) {
  const parsed = new URL(url);
  if (parsed.hostname === 'duckduckgo.com' && parsed.pathname.startsWith('/c/')) return false;
  return true;
}

function addDuckHits(results: Result[], seen: Set<string>, entries: unknown[], allowCategories: boolean) {
  const extras = entries.flatMap((entry) => entry && typeof entry === 'object' && Array.isArray((entry as { Topics?: unknown }).Topics)
    ? (entry as { Topics: unknown[] }).Topics : [entry]);
  for (const entry of extras) {
    if (!entry || typeof entry !== 'object') continue;
    const topic = entry as Record<string, unknown>;
    const url = httpsUrl(topic.FirstURL);
    const snippet = typeof topic.Text === 'string' ? text(topic.Text) : '';
    if (!url || !snippet || (!allowCategories && !usefulUrl(url))) continue;
    addResult(results, seen, {
      title: snippet.split(' - ')[0].slice(0, 100),
      url,
      displayUrl: displayUrl(url),
      snippet: snippet.slice(0, 320),
    });
  }
}

async function readJson(url: string) {
  const response = await fetch(url, {
    headers: { accept: 'application/json', 'user-agent': UA },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error('Search source failed');
  return response.json();
}

function addResult(results: Result[], seen: Set<string>, item: Result) {
  const key = (item.url ?? item.displayUrl).toLowerCase();
  if (!item.title || !item.snippet || seen.has(key) || results.length >= 10) return;
  seen.add(key);
  results.push(item);
}

export async function searchWeb(name: string): Promise<WebLookup> {
  const query = encodeURIComponent(name);
  const [wiki, duck] = await Promise.allSettled([
    readJson('https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=' + query + '&srlimit=8&format=json'),
    readJson('https://api.duckduckgo.com/?q=' + query + '&format=json&no_html=1&skip_disambig=1'),
  ]);

  const results: Result[] = [];
  const seen = new Set<string>();
  let panel: Panel | undefined;
  let photo: string | undefined;

  if (duck.status === 'fulfilled' && duck.value && typeof duck.value === 'object') {
    const data = duck.value as Record<string, unknown>;
    const abstractUrl = httpsUrl(data.AbstractURL);
    const abstract = typeof data.AbstractText === 'string' ? text(data.AbstractText) : '';
    const heading = typeof data.Heading === 'string' ? text(data.Heading) : name;
    if (abstractUrl && abstract) {
      addResult(results, seen, {
        title: heading,
        url: abstractUrl,
        displayUrl: displayUrl(abstractUrl),
        snippet: abstract.slice(0, 320),
      });
      panel = {
        title: heading,
        subtitle: typeof data.AbstractSource === 'string' ? data.AbstractSource : undefined,
        description: abstract.slice(0, 600),
      };
    }
    if (Array.isArray(data.Results)) addDuckHits(results, seen, data.Results, false);
  }

  if (wiki.status === 'fulfilled' && wiki.value && typeof wiki.value === 'object') {
    const hits = (wiki.value as { query?: { search?: unknown } }).query?.search;
    if (Array.isArray(hits)) {
      for (const hit of hits) {
        if (!hit || typeof hit !== 'object') continue;
        const row = hit as Record<string, unknown>;
        if (typeof row.title !== 'string') continue;
        const url = 'https://en.wikipedia.org/wiki/' + encodeURIComponent(row.title.replace(/ /g, '_'));
        const snippet = typeof row.snippet === 'string' ? text(row.snippet) : '';
        addResult(results, seen, {
          title: row.title.slice(0, 100),
          url,
          displayUrl: displayUrl(url),
          snippet: (snippet || row.title).slice(0, 320),
        });
      }
    }
  }

  if (results.length < 5 && duck.status === 'fulfilled' && duck.value && typeof duck.value === 'object') {
    const related = (duck.value as { RelatedTopics?: unknown }).RelatedTopics;
    if (Array.isArray(related)) addDuckHits(results, seen, related, false);
  }

  const lead = results[0];
  if (lead?.url?.startsWith('https://en.wikipedia.org/wiki/')) {
    try {
      const summary = await readJson('https://en.wikipedia.org/api/rest_v1/page/summary/' + lead.url.slice('https://en.wikipedia.org/wiki/'.length));
      if (summary && typeof summary === 'object') {
        const data = summary as Record<string, unknown>;
        const description = typeof data.extract === 'string' ? text(data.extract) : panel?.description;
        if (description) {
          panel = {
            title: typeof data.title === 'string' ? data.title : lead.title,
            subtitle: typeof data.description === 'string' ? data.description : panel?.subtitle,
            description: description.slice(0, 600),
          };
        }
        const thumb = data.thumbnail && typeof data.thumbnail === 'object' ? httpsUrl((data.thumbnail as { source?: unknown }).source) : undefined;
        if (thumb) photo = thumb;
      }
    } catch {}
  }

  if (!results.length) throw new Error('No live results');
  return { results, panel, photo };
}
