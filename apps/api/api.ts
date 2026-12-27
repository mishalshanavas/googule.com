import { randomUUID } from 'node:crypto';
import { ID_PATTERN, MAX_PROFILE_BYTES, MAX_UPLOAD_BYTES, firstName, searchPath, type EditProfile, type Lookup } from '../../packages/shared/profile';
import { blockedName } from '../../packages/shared/moderation';
import { FOOTER } from '../../packages/shared/copy';
import { EDIT_HEADER, createToken, tokenHash, verifyToken, viewerKey, type Action, type VerifyChallenge } from './auth';
import { sanitizePhoto, type Photos, type MemoryPhotos } from './photos';
import type { NameRecord, SavedProfile, Store } from './store';
import { ApiError, nameInput, profileInput, record, uploadId, writeName } from './validation';
import { searchWeb } from './web-search';

const NO_CACHE = 'no-store';
const PUBLIC_CACHE = 'public, max-age=0, s-maxage=60, must-revalidate, stale-if-error=0';
const fallbackDigest = tokenHash('invalid');
const limits = { create: 3, upload: 5, report: 10 };
const NOINDEX = { 'x-robots-tag': 'noindex, nofollow' };

const headers = {
  'cache-control': NO_CACHE,
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...headers, ...extra } });
}

async function getBytes(req: Request, limit: number) {
  if (Number(req.headers.get('content-length')) > limit) throw new ApiError(413, 'This request is too large.');
  const stream = req.body?.getReader();
  if (!stream) return Buffer.alloc(0);
  const chunks = [];
  let size = 0;
  while (true) {
    const { value, done } = await stream.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      void stream.cancel().catch(() => {});
      throw new ApiError(413, 'This request is too large.');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, size);
}

async function getJson(req: Request) {
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new ApiError(415, 'Send the request as JSON.');
  }
  const bytes = await getBytes(req, MAX_PROFILE_BYTES + 4096);
  let parsed: unknown;
  try { parsed = JSON.parse(bytes.toString('utf8')); } catch { throw new ApiError(400, 'Send valid JSON.'); }
  return record(parsed, 'Request');
}

function publicView(name: string, row?: NameRecord): Lookup {
  if (blockedName(name) || row?.hidden) return { status: 'unavailable' };
  if (!row?.entry) return { status: 'missing' };
  return { status: 'published', profile: row.entry.profile, hasPhoto: row.entry.photo?.state === 'approved' };
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

function preview(origin: string, name?: string, lookup?: Lookup) {
  const visible = name && lookup?.status !== 'unavailable';
  const title = escapeHtml(visible ? name + ' · Googule' : 'Googule · Parody search');
  const summary = escapeHtml(lookup?.status === 'published'
    ? lookup.profile.results[0].snippet
    : lookup?.status === 'missing'
      ? 'Open this search to see web results on Googule.'
      : 'Parody search from Googule.');
  const link = escapeHtml(origin + (visible ? searchPath(name) : '/'));
  const thumbnail = lookup?.status === 'published' && lookup.hasPhoto && name
    ? '<meta property="og:image" content="' + escapeHtml(origin + '/api/photo' + searchPath(name).slice('/search'.length)) + '">'
    : '';
  const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex,nofollow">' +
    '<title>' + title + '</title><meta property="og:type" content="website"><meta property="og:title" content="' + title +
    '"><meta property="og:description" content="' + summary + '"><meta property="og:url" content="' + link + '">' + thumbnail +
    '<meta name="twitter:card" content="summary"><body><h1>' + title + '</h1><p>' + summary +
    '</p><p><a href="' + link + '">Open Googule</a></p><footer>' + escapeHtml(FOOTER) + '</footer></body></html>';
  return new Response(html, { headers: { ...headers, ...NOINDEX, 'content-type': 'text/html; charset=utf-8', 'cache-control': PUBLIC_CACHE } });
}

interface Config {
  store: Store;
  photos: Photos;
  origin: string;
  ipSecret: string;
  verify: VerifyChallenge;
  localUploads?: MemoryPhotos;
  webSearch?: typeof searchWeb;
}

export function buildApi({ store, photos, origin, ipSecret, verify, localUploads, webSearch = searchWeb }: Config) {
  async function authenticate(id: string, req: Request) {
    const name = await store.nameForId(id);
    const row = name ? await store.lookup(name) : undefined;
    const valid = verifyToken(req.headers.get(EDIT_HEADER), row?.entry?.tokenHash ?? fallbackDigest);
    if (!valid || !name || !row?.entry || row.entry.id !== id) throw new ApiError(403, 'Open your original edit link to access this profile.');
    if (row.hidden || blockedName(name)) throw new ApiError(409, 'This profile is unavailable for editing.');
    return { name, entry: row.entry };
  }

  async function gate(body: Record<string, unknown>, ip: string | undefined, action: Action) {
    const key = viewerKey(ip, ipSecret);
    if (typeof body.challenge !== 'string' || !body.challenge || body.challenge.length > 2048) {
      throw new ApiError(400, 'Complete verification and retry.');
    }
    await verify(body.challenge, ip!, action);
    const hour = Math.floor(Date.now() / 3_600_000);
    const end = (hour + 1) * 3600;
    if (!await store.rate(action + ':' + hour + ':' + key, end, limits[action])) {
      throw new ApiError(429, 'You reached the hourly limit for this action. Try again after the reset.', Math.max(1, end - Math.floor(Date.now() / 1000)));
    }
    return key;
  }

  async function attach(name: string, id: unknown) {
    const body = await photos.staged(name, uploadId(id));
    if (!body) throw new ApiError(422, 'The photo upload is missing or invalid. Upload it again.');
    return { state: 'pending' as const, key: await photos.save(await sanitizePhoto(body)) };
  }

  async function cleanup(key: string | undefined) {
    if (key) await photos.remove(key).catch(() => {});
  }

  return async (req: Request, verifiedIp?: string): Promise<Response> => {
    try {
      const url = new URL(req.url);
      const path = url.pathname;
      const read = req.method === 'GET' || req.method === 'HEAD';
      const edit = new RegExp('^/api/(edit|profile)/(' + ID_PATTERN.source.slice(1, -1) + ')$').exec(path);

      if (read && ['/api/search', '/api/profile', '/api/photo', '/api/preview'].includes(path)) {
        const q = firstName(url.searchParams);
        let name: string;
        try { name = nameInput(q); } catch (error) {
          if (path === '/api/preview' && error instanceof ApiError) return preview(origin);
          throw error;
        }
        const row = blockedName(name) ? undefined : await store.lookup(name);
        const lookup = publicView(name, row);
        if (path === '/api/preview') return preview(origin, name, lookup);
        if (path === '/api/search' && lookup.status === 'missing') {
          const view = url.searchParams.get('view');
          return json(await webSearch(name, view === 'images' || view === 'books' ? view : 'all', store));
        }
        // The editor only needs the current status. Avoid sending someone else's results.
        if (path === '/api/profile' && url.searchParams.get('check') === '1') {
          return json({ status: lookup.status });
        }
        // Search must reflect the latest committed edit, even for an already published query.
        if (path === '/api/search') return json(lookup);
        if (path === '/api/profile') return json(lookup, 200, {
          'cache-control': lookup.status === 'missing' ? NO_CACHE : PUBLIC_CACHE,
        });
        if (lookup.status !== 'published' || !lookup.hasPhoto || !row?.entry?.photo) throw new ApiError(404, 'There is no published photo for this name.');
        const photo = await photos.fetch(row.entry.photo.key);
        if (!photo) throw new ApiError(404, 'There is no published photo for this name.');
        return new Response(new Uint8Array(photo), {
          headers: { ...headers, ...NOINDEX, 'content-type': 'image/webp', 'cache-control': PUBLIC_CACHE },
        });
      }

      if (read && edit?.[1] === 'edit') {
        const { name, entry } = await authenticate(edit[2], req);
        const response: EditProfile = { id: entry.id, name, revision: entry.revision, profile: entry.profile, photo: entry.photo?.state };
        return json(response);
      }

      if (req.method === 'POST' && path === '/api/profile') {
        const body = await getJson(req);
        const name = writeName(body.name);
        const profile = profileInput(body.profile);
        await gate(body, verifiedIp, 'create');
        const token = createToken();
        const id = randomUUID();
        const photo = body.uploadId === undefined ? undefined : await attach(name, body.uploadId);
        const entry = { id, tokenHash: tokenHash(token), revision: 1, profile, ...(photo ? { photo } : {}) };
        // An ambiguous transport failure may have committed the write. Keep the file in that case.
        if (!await store.create(name, entry)) {
          await cleanup(photo?.key);
          throw new ApiError(409, 'This search is taken or unavailable. Use your private edit link or choose another phrase.');
        }
        return json({ id, editLink: origin + '/edit/' + id + '#token=' + token }, 201);
      }

      if (req.method === 'PUT' && edit?.[1] === 'profile') {
        const { name, entry } = await authenticate(edit[2], req);
        const body = await getJson(req);
        if (body.revision !== entry.revision) throw new ApiError(409, 'The profile changed. Reload the editor before trying again.');
        const profile = profileInput(body.profile);
        const photo = body.uploadId === undefined ? undefined : await attach(name, body.uploadId);
        const next: SavedProfile = { ...entry, profile, revision: entry.revision + 1 };
        if (photo) next.photo = photo;
        if (body.removePhoto === true && !photo) delete next.photo;
        if (!await store.update(name, entry, next)) {
          await cleanup(photo?.key);
          throw new ApiError(409, 'The profile changed or became unavailable. Reload the editor before trying again.');
        }
        if (entry.photo?.key !== next.photo?.key) await cleanup(entry.photo?.key);
        return json({ revision: next.revision, photo: next.photo?.state });
      }

      if (req.method === 'POST' && path === '/api/report') {
        const body = await getJson(req);
        const name = writeName(body.name);
        const reporter = await gate(body, verifiedIp, 'report');
        const outcome = await store.report(name, reporter);
        if (outcome === 'retry') throw new ApiError(503, 'The report could not be recorded. Please retry.', 1);
        return json({ status: outcome });
      }

      if (req.method === 'POST' && path === '/api/upload-url') {
        const body = await getJson(req);
        const size = body.size;
        if (typeof size !== 'number' || !Number.isInteger(size) || size < 1 || size > MAX_UPLOAD_BYTES) {
          throw new ApiError(413, 'Choose a WebP photo of at most 200 KB.');
        }
        if (body.type !== 'image/webp') throw new ApiError(415, 'The photo must be WebP.');
        let name: string;
        if (body.id !== undefined) {
          if (typeof body.id !== 'string' || !ID_PATTERN.test(body.id)) throw new ApiError(400, 'Open the original edit link.');
          ({ name } = await authenticate(body.id, req));
          const key = viewerKey(verifiedIp, ipSecret);
          const hour = Math.floor(Date.now() / 3_600_000);
          const end = (hour + 1) * 3600;
          if (!await store.rate('upload:' + hour + ':' + key, end, limits.upload)) {
            throw new ApiError(429, 'You reached the hourly upload limit.', Math.max(1, end - Math.floor(Date.now() / 1000)));
          }
        } else {
          name = writeName(body.name);
          await gate(body, verifiedIp, 'upload');
          const row = await store.lookup(name);
          if (row?.hidden || row?.entry) throw new ApiError(409, 'Open the original edit link or choose another name.');
        }
        return json(await photos.grant(name, size), 201);
      }

      if (localUploads && req.method === 'PUT' && path.startsWith('/api/local-upload/')) {
        await localUploads.put(path.slice('/api/local-upload/'.length), req.headers.get('content-type'), req.headers.get('if-none-match'), await getBytes(req, MAX_UPLOAD_BYTES));
        return new Response(null, { status: 204, headers });
      }

      throw new ApiError(404, 'This API route does not exist.');
    } catch (error) {
      const extra: Record<string, string> = { ...NOINDEX };
      if (error instanceof ApiError) {
        if (error.retryAfter) extra['retry-after'] = String(error.retryAfter);
        return json({ error: error.message }, error.status, extra);
      }
      console.error('API dependency failure', error instanceof Error ? error.name : 'Unknown');
      return json({ error: 'The service is temporarily busy. Try again shortly.' }, 503, { ...extra, 'retry-after': '2' });
    }
  };
}
