import { Resolver } from 'node:dns/promises';
import { get } from 'node:https';
import type { IncomingMessage } from 'node:http';
import ipaddr from 'ipaddr.js';
import { parse, type DefaultTreeAdapterTypes } from 'parse5';
import sharp from 'sharp';
import type { DraftPhoto } from '../../packages/shared/profile-draft';

const maxBytes = 4 * 1024 * 1024;
const imageType = /^image\/(jpeg|png|webp|avif)$/;

export function publicAddress(address: string) {
  return ipaddr.process(address).range() === 'unicast';
}

// Resolve every hop and connect to the checked address while retaining the hostname for TLS.
async function download(url: URL, signal: AbortSignal, redirects = 0): Promise<{ url: URL; type: string; body: Buffer }> {
  if (url.protocol !== 'https:' || url.port || url.username || url.password || redirects > 3 ||
      url.href.length > 2048 || !url.hostname.includes('.') || ipaddr.isValid(url.hostname)) {
    throw new Error('Invalid photo source');
  }
  const resolver = new Resolver({ timeout: 1800, tries: 2 });
  const addresses = await resolver.resolve4(url.hostname);
  if (!addresses.length || addresses.some(address => !publicAddress(address))) throw new Error('Private address');
  let response: IncomingMessage | undefined;
  for (const address of addresses.slice(0, 2)) {
    signal.throwIfAborted();
    try {
      response = await new Promise<IncomingMessage>((resolve, reject) => {
        get(url, {
          agent: false, signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]), family: 4,
          lookup: (_name, _options, done) => done(null, address, 4),
          headers: { 'User-Agent': 'Googule/1.0 (https://googule.com/)', Accept: 'text/html,image/jpeg,image/png,image/webp,image/avif' },
        }, resolve).on('error', reject);
      });
      break;
    } catch {
      // A second public address may be reachable when the first edge times out.
    }
  }
  if (!response) throw new Error('Photo source unavailable');
  const { location } = response.headers;
  if (location && [301, 302, 303, 307, 308].includes(response.statusCode ?? 0)) {
    response.destroy();
    return download(new URL(location, url), signal, redirects + 1);
  }
  const type = response.headers['content-type']?.split(';')[0].trim().toLowerCase() ?? '';
  const limit = type === 'text/html' ? 512 * 1024 : maxBytes;
  if (response.statusCode !== 200 || (type !== 'text/html' && !imageType.test(type)) ||
      Number(response.headers['content-length']) > limit) {
    response.destroy();
    throw new Error('Unsupported photo source');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > limit) throw new Error('Photo source too large');
    chunks.push(chunk);
  }
  return { url, type, body: Buffer.concat(chunks) };
}

export function photoCandidates(html: string, page: URL) {
  const portraits: string[] = [];
  const previews: string[] = [];
  const nodes: DefaultTreeAdapterTypes.Node[] = [parse(html)];
  for (const node of nodes) {
    if ('childNodes' in node) nodes.push(...node.childNodes);
    if (!('tagName' in node)) continue;
    const attr = (name: string) => node.attrs.find(item => item.name === name)?.value ?? '';
    if (node.tagName === 'meta' && /^(og:image(:url|:secure_url)?|twitter:image(:src)?)$/i.test(attr('property') || attr('name'))) {
      previews.push(attr('content'));
    }
    if (node.tagName === 'img' && /avatar|portrait|headshot|profile[-_ ]?(photo|picture|image)|\bphoto\b/i.test(
      [attr('alt'), attr('class'), attr('id'), attr('src')].join(' '))) {
      portraits.push(attr('src') || attr('data-src'));
    }
  }
  const urls = new Set<string>();
  for (const value of [...portraits, ...previews]) {
    if (!value) continue;
    try {
      const url = new URL(value, page);
      if (url.protocol === 'https:') urls.add(url.href);
    } catch { continue; }
  }
  return [...urls].slice(0, 2);
}

async function preview(body: Buffer, source: string): Promise<DraftPhoto> {
  const image = sharp(body, { limitInputPixels: 16_000_000, failOn: 'warning' });
  const { format, pages } = await image.metadata();
  if (!['jpeg', 'png', 'webp', 'heif'].includes(format ?? '') || (pages ?? 1) !== 1) throw new Error('Invalid image');
  const data = await image.rotate().resize(500, 500, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 76 }).toBuffer();
  if (data.length > 100_000) throw new Error('Image too large');
  return { source, base64: data.toString('base64') };
}

export async function draftPhotos(links: string[], read = download) {
  const signal = AbortSignal.timeout(9000);
  const pages = await Promise.allSettled(links.map(async link => {
    const page = await read(new URL(link), signal);
    const source = page.url.hostname;
    if (imageType.test(page.type)) return preview(page.body, source);
    for (const candidate of photoCandidates(page.body.toString('utf8'), page.url)) {
      try {
        const image = await read(new URL(candidate), signal);
        if (imageType.test(image.type)) return await preview(image.body, source);
      } catch { continue; }
    }
    return undefined;
  }));
  const photos: DraftPhoto[] = [];
  for (const page of pages) {
    if (page.status === 'fulfilled' && page.value && !photos.some(photo => photo.base64 === page.value?.base64)) {
      photos.push(page.value);
    }
  }
  return photos;
}
