import { ADMIN_HEADER } from '../../packages/shared/admin';
import { adminAction, requireAdmin } from './admin';
import { draftInput, generateDraft, parseDraft } from './profile-draft';
import { randomUUID } from 'node:crypto';
import { resultIcons } from './result-icons';
import { resultDestination, requestLimit, normalizeName, phraseKey, MAX_PHOTOS, ID_PATTERN, MAX_UPLOAD_BYTES, firstName, profilePath, searchPath, type EditProfile, type Profile, type Lookup } from '../../packages/shared/profile';
import { DEBATE_DURATION, STORIES_PER_PAGE, MAX_QUERY_LENGTH, debatePath, type Debate } from '../../packages/shared/debate';
import { blockedName, blockedText } from '../../packages/shared/moderation';
import { FOOTER } from '../../packages/shared/copy';
import { EDIT_HEADER, createToken, tokenHash, verifyToken, viewerKey, type Action, type VerifyChallenge } from './auth';
import { inlinePhoto, sanitizePhoto, type Photos, type MemoryPhotos } from './photos';
import { photoKeys, resolveSearch, type DebateEntry, type DebateRecord, type NameRecord, type Photo, type SavedProfile, type Store } from './store';
import { ApiError, nameInput, profileInput, record, searchAliases, uploadId, writeName } from './validation';
import { debateMatcher } from './debate-matcher';
import { discoverProfile } from './profile-match';
import { colorQuestion, colorTopic } from './color-question';
import { searchWeb } from './web-search';
import { openAIDebates, validateArgument, type DebateAI } from './debate-ai';

const NO_CACHE = 'no-store';
const PUBLIC_CACHE = 'public, max-age=0, s-maxage=60, must-revalidate, stale-if-error=0';
const fallbackDigest = tokenHash('invalid');
const limits = { upload: 5, report: 10, stance: 5, draft: 5 };
const debateRoute = /^\/api\/stances\/([0-9a-f-]{36})$/;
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
  const bytes = await getBytes(req, requestLimit(new URL(req.url).pathname));
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw new ApiError(400, 'Send valid JSON.'); }
  return record(parsed, 'Request');
}

function publicView(name: string, row?: NameRecord): Lookup {
  if (blockedName(name) || blockedName(phraseKey(name)) || row?.hidden || (row?.entry?.searchName && blockedName(row.entry.searchName))) return { status: 'unavailable' };
  if (!row?.entry) return { status: 'missing' };
  const hasPhoto = row.entry.photo?.state === 'approved';
  const { profile, icons } = row.entry;
  const results = profile.results.map(({ url, favicon: storedIcon, ...result }) => {
    const destination = resultDestination(result.displayUrl);
    if (!destination) return result;
    const favicon = icons?.[destination.hostname];
    return { ...result, url: destination.href, ...(favicon && { favicon }) };
  });
  // Preserve hidden fields for the owner, but omit them from public responses.
  const visible = { ...profile, results };
  if (profile.panel?.hiddenSections?.length) {
    visible.panel = { ...profile.panel };
    for (const key of profile.panel.hiddenSections) delete visible.panel[key];
  }
  return { status: 'published', profile: visible, hasPhoto,
    ...(hasPhoto && { photoCount: photoKeys(row.entry.photo).length, photoRevision: row.entry.revision }) };
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

function preview(origin: string, name?: string, lookup?: Lookup, debate?: Debate | null) {
  const visible = name && lookup?.status !== 'unavailable';
  const title = escapeHtml(debate
    ? debate.topic + ' · ' + (debate.side === 'yes' ? 'For' : 'Against') + ' · Googule'
    : visible ? name + ' · Googule' : 'Googule · Parody search');
  const summary = escapeHtml(debate ? 'Open this debate on Googule.' : lookup?.status === 'published'
    ? lookup.profile.results[0].snippet
    : lookup?.status === 'missing'
      ? 'Open this search on Googule.'
      : 'Parody search from Googule.');
  const searchLink = visible ? (lookup?.status === 'published' ? profilePath(name) : searchPath(name)) : '/';
  const link = escapeHtml(origin + (debate ? debatePath(debate.id) : searchLink));
  const thumbnail = lookup?.status === 'published' && lookup.hasPhoto && name
    ? '<meta property="og:image" content="' + escapeHtml(origin + '/api/photo' + searchPath(name).slice('/search'.length)) + '">'
    : '';
  const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex,nofollow">' +
    '<title>' + title + '</title><meta property="og:type" content="website"><meta property="og:title" content="' + title +
    '"><meta property="og:description" content="' + summary + '"><meta property="og:url" content="' + link + '">' + thumbnail +
    '<meta name="twitter:card" content="summary"><body><h1>' + title + '</h1><p>' + summary +
    '</p><p><a href="' + link + '">Open Googule</a></p><footer>' + escapeHtml(FOOTER) + '</footer></body></html>';
  return new Response(html, { headers: { ...headers, ...NOINDEX, 'content-type': 'text/html; charset=utf-8', 'cache-control': debate !== undefined ? NO_CACHE : PUBLIC_CACHE } });
}

interface Config {
  store: Store;
  photos: Photos;
  origin: string;
  ipSecret: string;
  verify: VerifyChallenge;
  localUploads?: MemoryPhotos;
  debateAI?: DebateAI;
  draftAI?: typeof generateDraft;
  webSearch?: typeof searchWeb;
  adminHash?: string;
  iconRequest?: typeof fetch;
  now?: () => number;
}

export function buildApi({ store, photos, origin, ipSecret, verify, localUploads, draftAI = generateDraft, debateAI = openAIDebates(), webSearch = searchWeb, iconRequest, adminHash, now = Date.now }: Config) {
  async function checkAdmin(req: Request, ip?: string) {
    if (adminHash) {
      const hour = Math.floor(now() / 3_600_000);
      const end = (hour + 1) * 3600;
      if (!await store.rate('admin:' + hour + ':' + viewerKey(ip, ipSecret), end, 120)) {
        throw new ApiError(429, 'Admin request limit reached.', Math.max(1, end - Math.floor(now() / 1000)));
      }
    }
    requireAdmin(req, adminHash);
  }

  async function authenticate(id: string, req: Request, ip?: string) {
    const admin = req.headers.has(ADMIN_HEADER);
    if (admin) await checkAdmin(req, ip);
    const name = await store.nameForId(id);
    const row = name ? await store.lookup(name) : undefined;
    const valid = verifyToken(req.headers.get(EDIT_HEADER), row?.entry?.tokenHash ?? fallbackDigest);
    const delegated = !admin && !valid && !!row?.entry?.sharedHash && (row.entry.sharedUntil ?? 0) > now() &&
      verifyToken(req.headers.get(EDIT_HEADER), row.entry.sharedHash);
    if ((!admin && !valid && !delegated) || !name || !row?.entry || row.entry.id !== id) throw new ApiError(403, 'Open your original edit link to access this profile.');
    if (row.hidden || blockedName(name) || blockedName(phraseKey(name))) throw new ApiError(409, 'This profile is unavailable for editing.');
    return { name, entry: row.entry, delegated };
  }

  async function gate(body: Record<string, unknown>, ip: string | undefined, action: Action) {
    const key = viewerKey(ip, ipSecret);
    if (typeof body.challenge !== 'string' || !body.challenge || body.challenge.length > 2048) {
      throw new ApiError(400, 'Complete verification and retry.');
    }
    await verify(body.challenge, ip!, action);
    if (action === 'create') return key;
    const hour = Math.floor(now() / 3_600_000);
    const end = (hour + 1) * 3600;
    if (!await store.rate(action + ':' + hour + ':' + key, end, limits[action])) {
      throw new ApiError(429, 'You reached the hourly limit for this action. Try again after the reset.', Math.max(1, end - Math.floor(now() / 1000)));
    }
    return key;
  }

  function activeDebate(id: string, row?: DebateRecord): Debate | undefined {
    if (!row?.argument || blockedName(row.topic) || blockedName(phraseKey(row.topic)) || row.ended || row.expiresAt === undefined || row.expiresAt <= now()) return;
    return { id, topic: row.topic, side: row.side, expiresAt: row.expiresAt, ...row.argument };
  }

  // Keep old reservations for idempotency, but never reactivate a replaced publication.
  async function currentRow(id: string) {
    const row = await store.debate(id);
    if (row?.argument && !(await store.debateEntries(now())).some(entry => entry.id === id)) return { ...row, ended: true as const };
    return row;
  }

  async function createDebate(req: Request, ip?: string) {
    const body = await getJson(req);
    const { id, side } = body;
    const topic = writeName(body.topic);
    const token = req.headers.get(EDIT_HEADER);
    if (typeof id !== 'string' || !ID_PATTERN.test(id) || (side !== 'yes' && side !== 'no') ||
        !token || !/^[a-zA-Z0-9_-]{43}$/.test(token) || blockedText(topic)) {
      throw new ApiError(400, 'Enter a topic and choose For or Against to start a debate.');
    }

    const debateId = id;
    function existing(row?: DebateRecord) {
      if (!row) return;
      if (!verifyToken(token, row.tokenHash) || row.topic !== topic || row.side !== side) {
        throw new ApiError(409, 'This debate request is already in use.');
      }
      const debate = activeDebate(debateId, row);
      if (debate) return json({ status: 'debate', debate });
      if (row.argument) throw new ApiError(410, 'This debate has ended.');
      if (row.leaseUntil > now()) throw new ApiError(409, 'This debate is being prepared. Try again shortly.', 2);
    }

    const previous = existing(await currentRow(id));
    if (previous) return previous;
    await gate(body, ip, 'stance');
    const lease = randomUUID();
    const started = now();
    const reserved = await store.reserveDebate(id, {
      lease, leaseUntil: started + 30_000, tokenHash: tokenHash(token), topic, side,
      expires: Math.ceil((started + DEBATE_DURATION) / 1000),
    }, started);
    if (!reserved) {
      return existing(await currentRow(id)) ?? json({ error: 'Retry to publish this debate.' }, 409);
    }

    let argument;
    try {
      argument = validateArgument(await debateAI.generate(topic, side));
    } catch {
      await store.releaseDebate(id, lease);
      throw new ApiError(503, 'The argument couldn’t be prepared. Retry to publish your debate.', 2);
    }
    const expiresAt = now() + DEBATE_DURATION;
    if (!await store.publishDebate(id, lease, argument, expiresAt, {
      id, topic, expiresAt, key: colorTopic(topic) ?? 'topic:' + questionForm(topic),
    })) {
      return existing(await currentRow(id)) ?? json({ error: 'Retry to publish this debate.' }, 409);
    }
    return json({ status: 'debate', debate: { id, topic, side, expiresAt, ...argument } }, 201);
  }

  async function secondPage(id: string) {
    const row = await currentRow(id);
    const debate = activeDebate(id, row);
    if (!debate || !row?.argument) throw new ApiError(410, 'This debate has ended.');
    if (debate.stories?.length !== STORIES_PER_PAGE) {
      throw new ApiError(404, 'No more results are available.');
    }
    // Use a separate reservation so ordinary searches never read page two.
    const key = id + ':page2';
    const cached = await store.debate(key);
    if (cached?.argument && cached.tokenHash === row.tokenHash && cached.expiresAt === debate.expiresAt) {
      if (!activeDebate(id, await currentRow(id))) throw new ApiError(410, 'This debate has ended.');
      return json({ stories: cached.argument.stories });
    }
    if (!debateAI.more) throw new ApiError(404, 'No more results are available.');
    const lease = randomUUID();
    const started = now();
    if (!await store.reserveDebate(key, {
      lease, leaseUntil: started + 30_000, tokenHash: row.tokenHash,
      topic: row.topic, side: row.side, expires: row.expires,
    }, started)) return json({ pending: true }, 202);

    let page;
    try {
      const stories = await debateAI.more(row.topic, row.side, row.argument);
      page = validateArgument({ opening: debate.opening, points: [], stories });
      const previous = new Set(debate.stories.map(story => story.title.toLowerCase()));
      if (page.stories?.length !== STORIES_PER_PAGE || page.stories.some(story => previous.has(story.title.toLowerCase()))) {
        throw new Error('Incomplete or repeated page');
      }
    } catch {
      await store.releaseDebate(key, lease);
      throw new ApiError(503, 'Couldn’t load more results. Please retry.');
    }
    if (!activeDebate(id, await currentRow(id))) {
      await store.releaseDebate(key, lease);
      throw new ApiError(410, 'This debate has ended.');
    }
    if (!await store.publishDebate(key, lease, page, debate.expiresAt)) return json({ pending: true }, 202);
    if (!activeDebate(id, await currentRow(id))) throw new ApiError(410, 'This debate has ended.');
    return json({ stories: page.stories });
  }

  // Moving a single copula to the front turns a statement into a yes/no question.
  // Preserve all other words, including negation, and leave ambiguous cases to the model.
  function questionForm(phrase: string) {
    const clean = phrase.replace(/[?!.。！？]+$/u, '').trim();
    const match = /^(.+?) (is|are|was|were) (.+)$/u.exec(clean);
    if (!match || /\b(?:is|are|was|were)\b/u.test(match[1] + ' ' + match[3])) return clean;
    return match[2] + ' ' + match[1] + ' ' + match[3];
  }

  const classify = debateMatcher(debateAI, now);

  async function matchDebate(entries: DebateEntry[], query: string, ip?: string) {
    if (!entries.length) return;
    try {
      let id: string | undefined;
      let relation: Awaited<ReturnType<DebateAI['matches']>> | undefined;
      for (const entry of entries) {
        relation = colorQuestion(entry.topic, query);
        if (!relation) continue;
        // Rejecting one color does not establish a different color.
        if (relation === 'opposite' && (await store.debate(entry.id))?.side === 'no') return;
        id = entry.id;
        break;
      }
      if (!id) {
        const viewer = viewerKey(ip, ipSecret);
        const hour = Math.floor(now() / 3_600_000);
        if (!await store.rate('stance-match:' + hour + ':' + viewer, (hour + 1) * 3600, 60)) return;
        const match = await classify(entries, query);
        if (!match) return;
        ({ id, relation } = match);
      }
      if (!id || !relation) return;
      const saved = activeDebate(id, await currentRow(id));
      if (!saved || relation === true) return saved;
      const conclusion = saved.opening.replace(/^(?:yes|no)\s*[,.:!—–-]\s*/iu, '');
      if (relation === 'open') return { ...saved, opening: conclusion };
      const agree = (relation === 'same') === (saved.side === 'yes');
      return { ...saved, opening: (agree ? 'Yes. ' : 'No. ') + conclusion };
    } catch {
      // Profile search still works when semantic matching is temporarily unavailable.
    }
  }

  async function attach(name: string, id: unknown) {
    const body = await photos.staged(name, uploadId(id));
    if (!body) throw new ApiError(422, 'The photo upload is missing or invalid. Upload it again.');
    return { state: 'approved' as const, key: await photos.save(await sanitizePhoto(body)) };
  }

  async function profilePhoto(name: string, body: Record<string, unknown>, profile: Profile, previous?: Photo): Promise<Photo | undefined> {
    const { publishPhoto, removePhoto, gallery, uploadId, photoBase64 } = body;
    if ([publishPhoto, removePhoto].some(flag => flag !== undefined && typeof flag !== 'boolean') ||
        [publishPhoto === true, removePhoto === true, gallery !== undefined, uploadId !== undefined,
          photoBase64 !== undefined].filter(Boolean).length > 1) {
      throw new ApiError(400, 'Choose a single photo action.');
    }
    if (publishPhoto && previous?.state !== 'pending') throw new ApiError(400, 'There is no pending photo to publish.');
    const before = photoKeys(previous);
    let count = previous?.state === 'approved' ? before.length : 0;
    if (Array.isArray(body.gallery)) count = body.gallery.length;
    else if (body.uploadId !== undefined || body.photoBase64 !== undefined) count = Math.max(1, count);
    else if (body.removePhoto) count = 0;
    else if (body.publishPhoto) count = before.length;
    if (profile.results.some(result => result.thumbnail !== undefined && result.thumbnail >= count)) {
      throw new ApiError(400, 'Choose a thumbnail from the current gallery.');
    }
    if (body.gallery !== undefined) {
      const items = body.gallery;
      if (!Array.isArray(items) || items.length > MAX_PHOTOS) {
        throw new ApiError(400, 'Choose up to ' + MAX_PHOTOS + ' photos.');
      }
      // Existing photos can only be referenced by position in this revision, never by storage key.
      const keys: string[] = [];
      try {
        for (const item of items) {
          if (typeof item === 'string') keys.push(await photos.save(await inlinePhoto(item)));
          else if (Number.isInteger(item) && previous?.state === 'approved' && before[item] && !keys.includes(before[item])) {
            keys.push(before[item]);
          } else throw new ApiError(400, 'Invalid or repeated photo selection.');
        }
      } catch (error) {
        await cleanupRemoved(keys, before);
        throw error;
      }
      return keys.length ? { state: 'approved', key: keys[0], extraKeys: keys.slice(1) } : undefined;
    }
    if (body.photoBase64 !== undefined || body.uploadId !== undefined) {
      const primary = body.uploadId !== undefined ? await attach(name, body.uploadId)
        : { state: 'approved' as const, key: await photos.save(await inlinePhoto(body.photoBase64)) };
      return previous?.state === 'approved' && previous.extraKeys?.length ? { ...primary, extraKeys: previous.extraKeys } : primary;
    }
    if (body.removePhoto === true) return undefined;
    if (body.publishPhoto === true && previous?.state === 'pending') return { ...previous, state: 'approved' };
    return previous;
  }

  async function cleanupRemoved(oldKeys: string[], retained: string[]) {
    await Promise.all(oldKeys.filter(key => !retained.includes(key)).map(cleanup));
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

      if (req.method === 'POST' && path === '/api/admin') {
        await checkAdmin(req, verifiedIp);
        return json(await adminAction(store, await getJson(req), now(), origin, photos), 200, NOINDEX);
      }

      if (req.method === 'POST' && path === '/api/stances') return await createDebate(req, verifiedIp);

      const stance = debateRoute.exec(path);
      if (stance && ID_PATTERN.test(stance[1]) && req.method === 'POST' && url.searchParams.get('page') === '2') {
        await getJson(req);
        return await secondPage(stance[1]);
      }
      if (stance && ID_PATTERN.test(stance[1]) && req.method === 'PUT') {
        const id = stance[1];
        const row = await store.debate(id);
        if (!verifyToken(req.headers.get(EDIT_HEADER), row?.tokenHash ?? fallbackDigest) || !row?.argument) {
          throw new ApiError(403, 'Only the creator can end this debate.');
        }
        await store.endDebate(id, row.tokenHash);
        return json({ status: 'debate-inactive' });
      }

      const directDebate = url.searchParams.get('debate');
      const profileOnly = url.searchParams.get('profile') === '1';
      if (read && (path === '/api/search' || path === '/api/preview') && !profileOnly && directDebate !== null) {
        const debate = ID_PATTERN.test(directDebate) ? activeDebate(directDebate, await currentRow(directDebate)) : undefined;
        if (path === '/api/preview') return preview(origin, undefined, undefined, debate ?? null);
        return json(debate ? { status: 'debate', debate } : { status: 'debate-inactive' });
      }

      if (read && ['/api/search', '/api/profile', '/api/photo', '/api/preview'].includes(path)) {
        const q = firstName(url.searchParams);
        let name: string;
        try { name = path === '/api/search' && !profileOnly ? nameInput(q, MAX_QUERY_LENGTH) : nameInput(q); } catch (error) {
          if (path === '/api/preview' && error instanceof ApiError) return preview(origin);
          throw error;
        }
        const reserved = blockedName(name) || blockedName(phraseKey(name));
        const general = path === '/api/search' && !profileOnly && !reserved;
        const check = path === '/api/profile' && url.searchParams.get('check') === '1';
        // Resolve visibility before doing any fuzzy or paid work. An exact debate
        // can override a profile, but a classifier guess cannot.
        const [direct, entries] = await Promise.all([
          reserved ? { name, row: undefined } : resolveSearch(store, name, !general && !check),
          general ? store.debateEntries(now()) : [],
        ]);
        let match = direct;
        if (general && !direct.row?.hidden && !blockedName(direct.name)) {
          entries.sort((a, b) => b.expiresAt - a.expiresAt);
          const form = questionForm(name);
          const exact = entries.find(entry => questionForm(entry.topic) === form);
          if (exact) {
            const debate = activeDebate(exact.id, await currentRow(exact.id));
            if (debate) return json({ status: 'debate', debate });
          }
          if (!direct.row?.entry) match = await discoverProfile(store, name) ?? direct;
          if (!match.row?.entry) {
            const debate = await matchDebate(entries, name, verifiedIp);
            if (debate) return json({ status: 'debate', debate });
          }
        }
        const { row } = match;
        const lookup = publicView(match.name, row);
        const primary = lookup.status === 'published' ? row?.entry?.searchName ?? match.name : match.name;
        if (path === '/api/preview') return preview(origin, primary, lookup);
        // The editor only needs the current status. Avoid sending someone else's results.
        if (check) {
          return json({ status: lookup.status });
        }
        // Search must reflect the latest committed edit, even for an already published query.
        if (path === '/api/search') {
          // Reserved names cannot host a parody profile, but can have ordinary web results.
          const webOnly = reserved && !blockedText(name) && !blockedText(phraseKey(name));
          if (!profileOnly && (lookup.status === 'missing' || webOnly)) {
            const results = await webSearch(name, store);
            return json(results.length ? { status: 'web', results } : { status: 'missing' });
          }
          // Keep the original query in the search box, but target the matched record for actions.
          if (lookup.status === 'published' && url.searchParams.get('canonical') === '1') {
            return json({ ...lookup, canonicalName: normalizeName(primary) });
          }
          return json(lookup);
        }
        if (path === '/api/profile') return json(lookup, 200, {
          'cache-control': lookup.status === 'missing' ? NO_CACHE : PUBLIC_CACHE,
        });
        if (lookup.status !== 'published' || !lookup.hasPhoto || !row?.entry?.photo) throw new ApiError(404, 'There is no published photo for this name.');
        const index = url.searchParams.get('index') ?? '0';
        const key = /^\d+$/.test(index) && photoKeys(row.entry.photo)[Number(index)];
        const photo = key && await photos.fetch(key);
        if (!photo) throw new ApiError(404, 'There is no published photo for this name.');
        return new Response(new Uint8Array(photo), {
          headers: { ...headers, ...NOINDEX, 'content-type': 'image/webp', 'cache-control': PUBLIC_CACHE },
        });
      }

      if (read && edit?.[1] === 'edit') {
        const { name, entry, delegated } = await authenticate(edit[2], req, verifiedIp);
        const response: EditProfile = {
          ...(delegated && { delegated: true }),
          id: entry.id, name: entry.searchName ?? name, revision: entry.revision, profile: entry.profile,
          aliases: entry.aliases, matchName: entry.matchName, photo: entry.photo?.state, photoCount: photoKeys(entry.photo).length,
        };
        return json(response);
      }

      if (req.method === 'POST' && path === '/api/profile-draft') {
        const body = await getJson(req);
        if (body.import !== undefined) {
          if (typeof body.import !== 'string') throw new ApiError(400, 'Choose a JSON file.');
          if (Buffer.byteLength(body.import) > 32 * 1024) throw new ApiError(413, 'Choose a profile JSON file up to 32 KB.');
          return json(parseDraft(body.import));
        }
        const input = draftInput(body.name, body.source);
        await gate(body, verifiedIp, 'draft');
        return json(await draftAI(input));
      }

      if (req.method === 'POST' && path === '/api/profile') {
        const body = await getJson(req);
        const name = writeName(body.name);
        const aliases = searchAliases(body.aliases === undefined ? [] : body.aliases, name);
        const profile = profileInput(body.profile);
        await gate(body, verifiedIp, 'create');
        const id = randomUUID();
        const token = createToken();
        const [photo, icons] = await Promise.all([profilePhoto(name, body, profile), resultIcons(profile, {}, iconRequest)]);
        const entry: SavedProfile = { id, tokenHash: tokenHash(token), revision: 1, profile, icons, aliases, matchName: true,
          searchName: String(body.name).trim().replace(/\s+/gu, ' '), ...(photo ? { photo } : {}) };
        // An ambiguous transport failure may have committed the write. Keep the file in that case.
        if (!await store.create(name, entry)) {
          await cleanupRemoved(photoKeys(photo), []);
          throw new ApiError(409, aliases.length ? 'This name or a keyword is already taken. Try a more specific phrase.'
            : 'This name or topic is already taken. Try a more specific name.');
        }
        return json({ id, editLink: origin + '/edit/' + id + '#token=' + token }, 201);
      }

      if (req.method === 'PUT' && edit?.[1] === 'profile') {
        const { name, entry, delegated } = await authenticate(edit[2], req, verifiedIp);
        const body = await getJson(req);
        if ((delegated || req.headers.has(ADMIN_HEADER)) && entry.photo?.state === 'pending' && body.publishPhoto) {
          throw new ApiError(403, 'Only the profile owner can publish a private photo.');
        }
        if (body.revision !== entry.revision) throw new ApiError(409, 'The profile changed. Reload the editor before trying again.');
        const profile = profileInput(body.profile);
        // Keep the storage key, reports and private edit link stable across name changes.
        const primary = body.name === undefined ? entry.searchName ?? name : String(body.name).trim().replace(/\s+/gu, ' ');
        const normalized = body.name === undefined ? normalizeName(primary) : writeName(body.name);
        const aliases = searchAliases(body.aliases === undefined ? entry.aliases ?? [] : body.aliases, normalized).filter(alias => alias !== name);
        const [photo, icons] = await Promise.all([
          profilePhoto(name, body, profile, entry.photo), resultIcons(profile, entry.icons, iconRequest),
        ]);
        const next: SavedProfile = { ...entry, profile, icons, aliases, revision: entry.revision + 1 };
        if (normalized !== name || entry.matchName) next.searchName = primary;
        else delete next.searchName;
        if (photo) next.photo = photo;
        else delete next.photo;
        if (delegated && (entry.sharedUntil ?? 0) <= now()) {
          await cleanupRemoved(photoKeys(photo), photoKeys(entry.photo));
          throw new ApiError(403, 'This shared edit link has expired.');
        }
        if (!await store.update(name, entry, next)) {
          await cleanupRemoved(photoKeys(photo), photoKeys(entry.photo));
          throw new ApiError(409, 'The name or a keyword is taken, or this profile changed. Check the name and keywords or reload.');
        }
        await cleanupRemoved(photoKeys(entry.photo), photoKeys(photo));
        return json({ revision: next.revision, photo: next.photo?.state, photoCount: photoKeys(photo).length });
      }

      if (req.method === 'POST' && path === '/api/report') {
        const body = await getJson(req);
        const name = writeName(body.name);
        const reporter = await gate(body, verifiedIp, 'report');
        const match = await resolveSearch(store, name);
        const outcome = await store.report(match.name, reporter);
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
          ({ name } = await authenticate(body.id, req, verifiedIp));
          const key = viewerKey(verifiedIp, ipSecret);
          const hour = Math.floor(now() / 3_600_000);
          const end = (hour + 1) * 3600;
          if (!await store.rate('upload:' + hour + ':' + key, end, limits.upload)) {
            throw new ApiError(429, 'You reached the hourly upload limit.', Math.max(1, end - Math.floor(now() / 1000)));
          }
        } else {
          name = writeName(body.name);
          await gate(body, verifiedIp, 'upload');
          const { row } = await resolveSearch(store, name, false);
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
