import { parse, type DefaultTreeAdapterTypes } from 'parse5';
import { blockedText } from '../../packages/shared/moderation';

const profiles = new Map([
  ['github.com', /^\/[a-z\d-]{1,39}$/i],
  ['gitlab.com', /^\/[\w.-]+$/],
  ['linkedin.com', /^\/in\/[\w-]+$/i],
  ['instagram.com', /^\/[\w.]+$/],
  ['x.com', /^\/\w{1,15}$/],
  ['twitter.com', /^\/\w{1,15}$/],
  ['youtube.com', /^\/@[\w.-]+$/],
  ['behance.net', /^\/[\w.-]+$/],
  ['dribbble.com', /^\/[\w.-]+$/],
  ['medium.com', /^\/@[\w.-]+$/],
  ['dev.to', /^\/[\w-]+$/],
]);
const reserved = /^\/(?:share|intent|login|logout|register|signup|settings|about|explore|topics|marketplace|pricing|features|home|search|notifications|messages|privacy|terms|contact|support|help|orgs|sponsors|enterprise|business|blog|reels|stories|p)$/i;
const portfolio = /^\/(?:about(?:-me)?|bio|experience|resume|cv|(?:projects?|work|portfolio|publications|writing|blog)(?:\/[\w-]+)?)(?:\.html?)?$/i;
const host = (url: URL) => url.hostname.replace(/^www\./, '')
  .replace(/^[a-z]{2}\.linkedin\.com$/, 'linkedin.com').replace(/^mobile\.twitter\.com$/, 'twitter.com');
const path = (url: URL) => url.pathname.replace(/\/+$/, '');
const identity = (url: URL) => {
  const domain = host(url);
  if (!profiles.has(domain)) return domain + path(url);
  return (domain === 'twitter.com' ? 'x.com' : domain) + path(url).toLowerCase();
};

export function portfolioLinks(pages: { url: URL; links: string[] }[], originals: string[]) {
  const seen = new Set([...originals.map(link => identity(new URL(link))), ...pages.map(page => identity(page.url))]);
  const candidates: { url: URL; social: boolean; rank: number }[] = [];
  for (const page of pages) {
    // A supplied social profile is a destination, not a directory of related people.
    if (profiles.has(host(page.url))) continue;
    for (const href of page.links) {
      let url: URL;
      try { url = new URL(href, page.url); } catch { continue; }
      if (url.protocol !== 'https:' || url.port || url.username || url.password || url.pathname.length > 160) continue;
      const domain = host(url);
      const slug = path(url);
      const social = profiles.get(domain)?.test(slug) && !reserved.test(slug);
      const internal = domain === host(page.url) && portfolio.test(slug);
      if ((!social && !internal) || seen.has(identity(url))) continue;
      url.search = '';
      url.hash = '';
      if (blockedText(url.href)) continue;
      seen.add(identity(url));
      const rank = social ? (domain === 'github.com' ? 0 : 2)
        : /^\/(?:about|bio|experience|projects?|work|portfolio)/i.test(slug) ? 1 : 3;
      candidates.push({ url, social: !!social, rank });
    }
  }
  const sorted = candidates.sort((a, b) => a.rank - b.rank);
  const first = sorted[0];
  if (!first) return [];
  // Prefer one page about the work and one independent profile when both exist.
  const second = sorted.find(item => item.social !== first.social)
    ?? sorted.find(item => host(item.url) !== host(first.url)) ?? sorted[1];
  return second ? [first.url, second.url] : [first.url];
}

export function pageExcerpt(html: string) {
  const metadata = new Set<string>();
  const text: string[] = [];
  const stack: DefaultTreeAdapterTypes.Node[] = [parse(html)];
  let length = 0;
  while (stack.length && length < 2200) {
    const node = stack.pop()!;
    if ('tagName' in node) {
      const attr = (key: string) => node.attrs.find(a => a.name === key)?.value;
      if (/^(script|style|nav|footer|form|noscript|svg|aside|iframe)$/.test(node.tagName) ||
        attr('hidden') !== undefined || attr('aria-hidden')?.toLowerCase() === 'true' ||
        /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(attr('style') ?? '')) continue;
      if (node.tagName === 'meta' && /^(?:description|og:description|og:title)$/i.test(attr('property') ?? attr('name') ?? '')) {
        const content = attr('content')?.trim();
        if (content && metadata.size < 4) metadata.add(content.slice(0, 350));
      }
    }
    if ('value' in node && node.nodeName === '#text') {
      const value = node.value.trim().replace(/\s+/gu, ' ');
      if (value) { text.push(value); length += value.length; }
    }
    if ('childNodes' in node) {
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]);
    }
  }
  const interstitial = /^(?:sign in|access denied|just a moment|verify you are human|log in|security check)\b/i;
  if (interstitial.test(text[0] ?? '')) return '';
  const excerpt = [...new Set([...metadata, ...text])].join(' ').replace(/\S+@\S+\.\S+/gu, '')
    .replace(/\+?\d[\d ().-]{7,}\d/g, match => /^\d{4}-\d{2}-\d{2}$/.test(match) ? match : '')
    .replace(/\s+/gu, ' ').trim().slice(0, 1200).replace(/[\uD800-\uDBFF]$/, '');
  return excerpt.length >= 24 && !blockedText(excerpt) &&
    !interstitial.test(excerpt) ? excerpt : '';
}
