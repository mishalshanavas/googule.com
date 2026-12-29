import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import sharp from 'sharp';
import { S3Client } from '@aws-sdk/client-s3';
import { firstName, formatSearchTags, MAX_ALIASES, uniqueKeywords, normalizeName, profilePath, searchPath, searchTags } from '../packages/shared/profile';
import { demoProfiles } from '../packages/shared/demo-profiles';
import { BLOCKLIST_VERSION, blockedName, blockedText } from '../packages/shared/moderation';
import { buildApi } from '../apps/api/api';
import { createToken, tokenHash, turnstile, verifyToken } from '../apps/api/auth';
import { MemoryPhotos } from '../apps/api/photos';
import { S3Photos } from '../apps/api/s3';
import { MemoryStore } from '../apps/api/store';
import { randomUUID } from 'node:crypto';
import { DEBATE_DURATION, debatePath } from '../packages/shared/debate';
import { searchWeb } from '../apps/api/web-search';
import { openAIDebates } from '../apps/api/debate-ai';
import { DynamoStore } from '../apps/api/dynamo';
import { ApiError, nameInput } from '../apps/api/validation';
import { draftPhotos, publicAddress } from '../apps/api/draft-photos';
import { playfulResults } from '../packages/shared/profile-draft';
import { draftInput } from '../apps/api/profile-draft';

const origin = 'https://googule.com';
const example = {
  results: [{ title: 'Town notebook', displayUrl: 'digest.example/news', snippet: 'Details < & "notes".', date: '2024-02-29' }],
  panel: { title: 'A Sample', description: 'Local fictional profile.' },
};

function fixture(config: Partial<Parameters<typeof buildApi>[0]> = {}) {
  const store = new MemoryStore(config.now);
  const photos = new MemoryPhotos();
  const challenge = turnstile('test-secret', ['googule.com'], (async (_url, options) => {
    const body = options?.body as URLSearchParams;
    const token = body.get('response');
    if (token === 'expired' || token === 'invalid') {
      return Response.json({ success: false, 'error-codes': [token === 'expired' ? 'timeout-or-duplicate' : 'invalid-input-response'] });
    }
    return Response.json({ success: true, hostname: 'googule.com', action: token });
  }) as typeof fetch);
  const handle = buildApi({
    store, photos, localUploads: photos, origin, ipSecret: 'test-secret', verify: challenge, webSearch: async () => [], ...config,
  });
  function request(path: string, method = 'GET', body?: object, ip = '192.0.2.1', headers: Record<string, string> = {}) {
    return handle(new Request(origin + path, {
      method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body),
    }), ip);
  }
  function create(name = 'a sample', extra: object = {}) {
    return request('/api/profile', 'POST', { name, profile: example, challenge: 'create', ...extra });
  }
  return { request, create, handle, store, photos };
}

test('names use the first decoded q and normalize whitespace and case', () => {
  assert.equal(normalizeName(' \tMISHAL\u00a0  Example\n'), 'mishal example');
  assert.equal(firstName(new URLSearchParams('oq=ignore&q=%4DiShal+%C3%89xample&q=alternate')), 'mishal éxample');
  assert.equal(firstName(new URLSearchParams('%71=First%2BName&q=Second')), 'first+name');
  assert.equal(firstName(new URLSearchParams('q=&q=second')), '');
  assert.equal(firstName(new URLSearchParams('oq=second')), '');
  assert.equal(searchPath('  MISHAL / EXAMPLE '), '/search?q=mishal+%2F+example');
  assert.throws(() => nameInput('#id:dummy'), ApiError);
});

const topic = 'pineapple belongs on pizza';
const argument = { opening: 'Pineapple brings contrast to a savory pizza.', points: ['Sweetness balances a salty topping.'] };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function stanceRequest(request: ReturnType<typeof fixture>['request'], side = 'yes') {
  const id = randomUUID();
  const auth = { 'x-googule-edit-token': createToken() };
  const body = { id, topic, side, challenge: 'stance' };
  const publish = (fields: object = {}, headers = auth) => request('/api/stances', 'POST', { ...body, ...fields }, undefined, headers);
  const link = '/api' + debatePath(id);
  return { id, auth, publish, link };
}

test('web results are only requested after a search misses saved content', async () => {
  const queries: string[] = [];
  const result = { title: 'Debate Lab', displayUrl: 'debatelab.app/', url: 'https://debatelab.app/', snippet: 'Debate practice.' };
  const { request, create } = fixture({
    async webSearch(query) { queries.push(query); return [result]; },
  });
  await create();
  assert.equal((await (await request('/api/search?q=a+sample')).json()).status, 'published');
  assert.equal((await (await request('/api/search?q=taylor+swift')).json()).status, 'web');
  assert.equal((await (await request('/api/profile?q=taylor+swift')).json()).status, 'unavailable');
  assert.equal((await (await request('/api/search?q=porn')).json()).status, 'unavailable');
  assert.deepEqual(await (await request('/api/search?q=missing&profile=1')).json(), { status: 'missing' });
  assert.deepEqual(await (await request('/api/profile?q=missing')).json(), { status: 'missing' });
  assert.deepEqual(await (await request('/api/search?debate=' + randomUUID())).json(), { status: 'debate-inactive' });
  const miss = await request('/api/search?q=DEBATEABL&q=other&oq=ignored');
  assert.deepEqual(await miss.json(), { status: 'web', results: [result] });
  assert.equal(miss.headers.get('cache-control'), 'no-store');
  assert.deepEqual(queries, ['taylor swift', 'debateabl']);
});

test('a failed web provider falls back to linked reference articles', async () => {
  const calls: string[] = [];
  const request: typeof fetch = async input => {
    const url = new URL(String(input));
    calls.push(url.hostname);
    if (url.hostname === 'api.tavily.com') return Response.json({}, { status: 503 });
    return Response.json({ pages: url.hostname === 'en.wikipedia.org'
      ? [{ key: 'Debate', title: 'Debate', description: 'A structured discussion' }] : [] });
  };
  const results = await searchWeb('structured discussion', new MemoryStore(), request);
  assert.deepEqual(results.map(result => result.url), ['https://en.wikipedia.org/wiki/Debate']);
  assert.deepEqual(calls.sort(), ['api.tavily.com', 'en.wikipedia.org', 'en.wiktionary.org']);
});

test('empty web and reference searches use cited links only, and cache the fallback', async t => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'test-key';
  t.after(() => {
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
  });
  const store = new MemoryStore();
  let calls = 0;
  const search = () => searchWeb('unlisted portfolio', store, async input => {
    const url = new URL(String(input));
    if (url.hostname === 'api.tavily.com') return Response.json({ results: [] });
    if (url.hostname !== 'api.openai.com') return Response.json({ pages: [] });
    calls++;
    const text = 'A portfolio of type designs.';
    return Response.json({ status: 'completed', output: [
      { type: 'web_search_call', status: 'completed' },
      { type: 'message', content: [{ type: 'output_text', text, annotations: [
        { type: 'url_citation', url: 'https://type.example/', title: 'Type studio', start_index: text.length },
        { type: 'url_citation', url: 'javascript:alert(1)', title: 'Invalid' },
      ] }] },
    ] });
  });
  const results = await search();
  assert.equal(results.length, 1);
  assert.equal(results[0].url, 'https://type.example/');
  assert.equal(results[0].snippet, 'A portfolio of type designs.');
  assert.deepEqual(await search(), results);
  assert.equal(calls, 1);
});

test('a miss can use linked dictionary title suggestions for a near spelling', async () => {
  const request: typeof fetch = async input => {
    const url = new URL(String(input));
    if (url.hostname === 'api.tavily.com') return Response.json({}, { status: 503 });
    return Response.json({ pages: url.pathname.endsWith('/title') ?
      [{ key: 'debatable', title: 'debatable' }] : [] });
  };
  const results = await searchWeb('debateabl', new MemoryStore(), request);
  assert.deepEqual(results.map(result => result.url), ['https://en.wiktionary.org/wiki/debatable']);
});

test('verified For and Against debates are published once and reused across browsers and rewordings', async () => {
  const rewordings = ['should pineapple go on pizza?', 'is pineapple a good pizza topping?', 'does pineapple ruin pizza?'];
  const generated: string[] = [];
  const webQueries: string[] = [];
  const webResult = { title: 'Pineapple', displayUrl: 'en.wikipedia.org/wiki/Pineapple',
    url: 'https://en.wikipedia.org/wiki/Pineapple', snippet: 'A tropical fruit.' };
  const { create, request } = fixture({
    async webSearch(query) { webQueries.push(query); return [webResult]; },
    debateAI: {
      async generate(value, side) {
        assert.equal(value, topic);
        generated.push(side);
        return side === 'yes' ? argument : { opening: 'Choose toppings that keep pizza savory.', points: [] };
      },
      async matches(value, query) {
        assert.equal(value, topic);
        return rewordings.includes(query);
      },
    },
  });
  const positive = stanceRequest(request);
  const negative = stanceRequest(request, 'no');
  assert.equal((await positive.publish({ challenge: 'create' })).status, 403);
  assert.deepEqual(await (await request(positive.link)).json(), { status: 'debate-inactive' });
  const forPost = await positive.publish();
  assert.equal(forPost.status, 201);
  const forResult = await forPost.json();
  assert.deepEqual(await (await positive.publish({ challenge: 'expired' })).json(), forResult);
  assert.equal((await positive.publish({ side: 'no' })).status, 409);
  const secondBrowser = await request(positive.link, 'GET', undefined, '192.0.2.2');
  assert.deepEqual(await secondBrowser.json(), forResult);
  assert.equal(secondBrowser.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Object.keys(forResult.debate).sort(), ['expiresAt', 'id', 'opening', 'points', 'side', 'topic']);

  for (const query of [topic, ...rewordings]) {
    const response = await request('/api/search?' + new URLSearchParams({ q: query }));
    assert.deepEqual(await response.json(), forResult);
  }
  const unrelated = '/api/search?' + new URLSearchParams({ q: 'is pineapple healthy?', active: positive.id });
  assert.deepEqual(await (await request(unrelated)).json(), { status: 'web', results: [webResult] });
  assert.deepEqual(webQueries, ['is pineapple healthy?']);
  await create('is pineapple healthy?');
  assert.equal((await (await request(unrelated)).json()).status, 'published');
  await create(topic);
  assert.deepEqual(await (await request('/api' + searchPath(topic) + '&active=' + positive.id)).json(), forResult);
  assert.equal((await (await request('/api' + profilePath(topic) + '&active=' + positive.id)).json()).status, 'published');
  const preview = await request(positive.link.replace('/api/search?', '/api/preview?'));
  assert.equal(preview.headers.get('cache-control'), 'no-store');
  assert.match(await preview.text(), /pineapple belongs on pizza · For · Googule/);
  const againstPost = await negative.publish();
  assert.equal(againstPost.status, 201);
  const against = await againstPost.json();
  assert.equal(against.debate.side, 'no');
  assert.notEqual(forResult.debate.opening, against.debate.opening);
  assert.deepEqual(await (await request(positive.link)).json(), { status: 'debate-inactive' });
  assert.equal((await positive.publish()).status, 410);
  const query = '/api' + searchPath(topic);
  assert.deepEqual(await (await request(query, 'GET', undefined, '192.0.2.3')).json(), against);
  assert.deepEqual(await (await request(query + '&active=' + positive.id)).json(), against);
  assert.deepEqual(generated, ['yes', 'no']);
});

test('debate expiry starts after generation and is enforced to the millisecond', async () => {
  let now = 1_800_000_000_100;
  const { request } = fixture({
    now: () => now,
    debateAI: {
      async generate() { now += 2_345; return argument; },
      async matches() { return true; },
    },
  });
  const debate = stanceRequest(request);
  const created = await (await debate.publish()).json();
  assert.equal(created.debate.expiresAt, now + DEBATE_DURATION);
  now = created.debate.expiresAt - 1;
  assert.deepEqual(await (await request(debate.link)).json(), created);
  assert.deepEqual(await (await debate.publish()).json(), created);
  now++;
  assert.deepEqual(await (await request(debate.link)).json(), { status: 'debate-inactive' });
  assert.deepEqual(await (await request('/api/search?q=pizza&active=' + debate.id)).json(), { status: 'missing' });
  assert.equal((await debate.publish()).status, 410);
});

test('only the creator can end a debate, including before an in-flight match returns', async () => {
  const entered = deferred<void>();
  const matched = deferred<boolean>();
  const { request } = fixture({ debateAI: {
    async generate() { return argument; },
    async matches() { entered.resolve(); return matched.promise; },
  } });
  const debate = stanceRequest(request);
  await debate.publish();
  const end = '/api/stances/' + debate.id;
  assert.equal((await request(end, 'PUT', {})).status, 403);
  const search = request('/api/search?q=pizza&active=' + debate.id);
  await entered.promise;
  assert.equal((await request(end, 'PUT', {}, undefined, debate.auth)).status, 200);
  assert.equal((await request(end, 'PUT', {}, undefined, debate.auth)).status, 200);
  matched.resolve(true);
  assert.deepEqual(await (await search).json(), { status: 'missing' });
  assert.deepEqual(await (await request(debate.link)).json(), { status: 'debate-inactive' });
});

test('concurrent creation and OpenAI failure never expose an unfinished debate', async () => {
  const entered = deferred<void>();
  const release = deferred<void>();
  let calls = 0;
  const { request } = fixture({ debateAI: {
    async generate() {
      if (++calls === 1) {
        entered.resolve();
        await release.promise;
        throw new Error('OpenAI failed');
      }
      return argument;
    },
    async matches() { throw new Error('OpenAI failed'); },
  } });
  const debate = stanceRequest(request);
  const first = debate.publish();
  await entered.promise;
  assert.equal((await debate.publish()).status, 409);
  assert.deepEqual(await (await request(debate.link)).json(), { status: 'debate-inactive' });
  release.resolve();
  assert.equal((await first).status, 503);
  assert.deepEqual(await (await request(debate.link)).json(), { status: 'debate-inactive' });
  assert.equal((await debate.publish()).status, 201);
  assert.equal((await debate.publish()).status, 200);
  assert.deepEqual(await (await request('/api/search?q=pizza&active=' + debate.id)).json(), { status: 'missing' });
  assert.equal(calls, 2);
});

test('the OpenAI adapter requests structured responses and rejects refusals', async (t) => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'test-key';
  t.after(() => {
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
  });
  const ai = openAIDebates(async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-key');
    const body = JSON.parse(String(init?.body));
    assert.equal(body.store, false);
    assert.equal(body.text.format.strict, true);
    const content = body.text.format.name === 'debate_argument' ?
      { type: 'output_text', text: JSON.stringify(argument) } : { type: 'refusal', refusal: 'Refused.' };
    return Response.json({ status: 'completed', output: [{ type: 'message', role: 'assistant', content: [content] }] });
  });
  assert.deepEqual(await ai.generate(topic, 'yes'), argument);
  await assert.rejects(ai.matches(topic, 'pizza'), /refused/);
});

const stageTable = process.env.GOOGULE_DYNAMO_TEST_TABLE;
test('the staging table persists profiles, debate reservations, expiry and early ending', { skip: !stageTable }, async () => {
  const store = new DynamoStore(stageTable!);
  let now = Date.now();
  let failNext = false;
  const { request: handle } = fixture({
    store, now: () => now, debateAI: {
      async generate() {
        if (failNext) { failNext = false; throw new Error('Simulated OpenAI failure'); }
        return argument;
      },
      async matches() { return true; },
    },
  });
  const ip = '2001:db8::' + randomUUID().slice(0, 4);
  const request: typeof handle = (path, method, body, _ip, headers) => handle(path, method, body, ip, headers);
  const name = 'stage smoke ' + randomUUID();
  const result = await request('/api/profile', 'POST', { name, challenge: 'create', profile: example });
  assert.equal(result.status, 201);
  const { id, editLink } = await result.json();
  const token = new URLSearchParams(new URL(editLink).hash.slice(1)).get('token')!;
  assert.equal((await request('/api/profile/' + id, 'PUT', { revision: 1, profile: example }, undefined, {
    'x-googule-edit-token': token,
  })).status, 200);
  assert.equal((await (await request('/api' + profilePath(name))).json()).status, 'published');

  const debate = stanceRequest(request, 'no');
  const results = await Promise.all([debate.publish(), debate.publish()]);
  assert.equal(results.filter(({ status }) => status === 201).length, 1, (await Promise.all(results.map(response => response.clone().text()))).join(', '));
  const saved = await (await request(debate.link)).json();
  assert.equal(saved.debate.side, 'no');
  assert.deepEqual(await (await debate.publish()).json(), saved);
  const ending = stanceRequest(request);
  failNext = true;
  assert.equal((await ending.publish()).status, 503);
  assert.deepEqual(await (await request(ending.link)).json(), { status: 'debate-inactive' });
  assert.equal((await ending.publish()).status, 201);
  assert.equal((await request('/api/stances/' + ending.id, 'PUT', {}, undefined, ending.auth)).status, 200);
  assert.deepEqual(await (await request(ending.link)).json(), { status: 'debate-inactive' });
  now = saved.debate.expiresAt;
  assert.deepEqual(await (await request(debate.link)).json(), { status: 'debate-inactive' });
});

test('the Maple Quill demo can be published and found by name', async () => {
  const { create, request } = fixture();
  const profile = demoProfiles['Maple Quill'];
  const gallery = await Promise.all(['quill', 'fair', 'binding', 'library'].map(name =>
    readFile(new URL('../apps/web/assets/maple-' + name + '.webp', import.meta.url), 'base64')));
  assert.equal((await create('Maple Quill', { profile, gallery })).status, 201);
  const result = await request('/api/profile?q=MAPLE+QUILL');
  assert.deepEqual(await result.json(), { status: 'published', hasPhoto: true, photoCount: 4, photoRevision: 1, profile });
});

test('the versioned blocklist matches aliases and boundaries', () => {
  assert.match(BLOCKLIST_VERSION, /^\d{4}-\d{2}-\d{2}\.\d+$/);
  for (const name of ['ELON-MUSK', 'Beyonce', 'ＳＲＫ', 'donAldTrump', 'M. CR7']) assert.equal(blockedName(name), true, name);
  assert.equal(blockedName('Elona Musker'), false);
  assert.equal(blockedName('Grapevine'), false);
  assert.equal(blockedText('A p.o.r.n'), true);
  assert.equal(blockedText('p.o.r.n'), true);
  assert.equal(blockedText('Read a sex tape report'), true);
});

test('edit tokens must match the digest and format', () => {
  const token = createToken();
  const digest = tokenHash(token);
  assert.match(token, /^[a-z0-9_-]{43}$/i);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.equal(verifyToken(token, digest), true);
  for (const invalid of [null, '', token.slice(1), createToken()]) assert.equal(verifyToken(invalid, digest), false);
});

test('creates are atomic, edit writes conflict on old revisions and public reads never disclose credentials', async () => {
  const { request, create } = fixture();
  const before = await request('/api/profile?q=A%20Sample');
  assert.deepEqual(await before.json(), { status: 'missing' });
  assert.equal(before.headers.get('cache-control'), 'no-store');
  const results = await Promise.all([create(), create(' A  SAMPLE ')]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
  const created = await results.find(({ status }) => status === 201)!.json();
  const token = new URLSearchParams(new URL(created.editLink).hash.slice(1)).get('token')!;
  const editUrl = '/api/edit/' + created.id;
  const auth = { 'x-googule-edit-token': token };
  assert.equal((await request(editUrl + '?token=' + token)).status, 403);
  assert.equal((await request(editUrl, 'GET', undefined, undefined, { 'x-googule-edit-token': createToken() })).status, 403);
  const edit = await request(editUrl, 'GET', undefined, undefined, auth);
  assert.equal(edit.headers.get('cache-control'), 'no-store');
  assert.equal((await edit.json()).revision, 1);
  const update = () => request('/api/profile/' + created.id, 'PUT', { revision: 1, profile: example }, undefined, auth);
  assert.deepEqual((await Promise.all([update(), update()])).map(({ status }) => status).sort(), [200, 409]);
  const publicRead = await request('/api/profile?q=A%20Sample&q=ignored&oq=discard');
  assert.match(publicRead.headers.get('cache-control')!, /s-maxage=60/);
  assert.deepEqual(await publicRead.json(), { status: 'published', hasPhoto: false, profile: example });
  const retired = await request('/api/web?q=A%20Sample');
  assert.equal(retired.status, 404);
  assert.equal(retired.headers.get('cache-control'), 'no-store');
});

test('validation rejects blocked and oversized profiles and malformed fields', async () => {
  const { request, create } = fixture();
  assert.deepEqual(await (await request('/api/profile?q=Taylor+Swift')).json(), { status: 'unavailable' });
  assert.equal((await create('Taylor Swift')).status, 422);
  const result = example.results[0];
  for (const changes of [{ date: '2025-02-29' }, { displayUrl: 'javascript:alert(1)' }, { title: '' }, { category: 'unknown' }]) {
    assert.equal((await create('different', { profile: { results: [{ ...result, ...changes }] } })).status, 400);
  }
  assert.equal((await create('different', { profile: { results: Array(31).fill(result) } })).status, 400);
  assert.equal((await create('different', { profile: { results: Array(30).fill({ ...result, snippet: 'x'.repeat(320), title: 'x'.repeat(100) }) } })).status, 413);
  assert.equal((await create('different', { profile: { results: [{ ...result, snippet: 'explicit sex' }] } })).status, 422);
});

test('the editor checks a normalized phrase and searches see edits immediately', async () => {
  const { request, create } = fixture();
  const phrase = 'Is a hot dog a sandwich?';
  const path = searchPath(phrase);
  const check = '/api/profile' + path.slice('/search'.length) + '&check=1';
  assert.deepEqual(await (await request(check)).json(), { status: 'missing' });
  const created = await (await create('  IS A  hot dog a sandwich? ')).json();
  const taken = await request(check);
  assert.equal(taken.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await taken.json(), { status: 'published' });
  const token = new URLSearchParams(new URL(created.editLink).hash.slice(1)).get('token')!;
  const profile = { results: [{ ...example.results[0], snippet: 'A split bun.\nA filling.' }] };
  const edited = await request('/api/profile/' + created.id, 'PUT', { revision: 1, profile }, undefined, {
    'x-googule-edit-token': token,
  });
  assert.equal(edited.status, 200);
  const search = await request('/api' + path);
  assert.equal(search.headers.get('cache-control'), 'no-store');
  assert.equal((await search.json()).profile.results[0].snippet, 'A split bun. A filling.');
});

test('natural questions and keywords resolve to one search without swallowing negation or other topics', async () => {
  const { request, create } = fixture();
  const lookup = async (query: string) => (await request('/api' + searchPath(query))).json();
  assert.equal((await create('Is a hot dog a sandwich?')).status, 201);
  for (const query of ['hot dog sandwich', 'Do hot dogs count as sandwiches?', 'Hot dogs are sandwiches', 'Is a hot dog considered a sandwich?']) {
    assert.deepEqual(await lookup(query), { status: 'published', hasPhoto: false, profile: example });
  }
  for (const query of ['hot dog', 'hot dog sandwich recipe', 'Is a hot dog not a sandwich?']) {
    assert.equal((await lookup(query)).status, 'missing');
  }
  assert.equal((await create('Hot dogs are sandwiches')).status, 409);
  assert.equal((await create('Is a hot dog not a sandwich?')).status, 201);
});

test('search tags deduplicate the main name and resolve quoted phrases and handles to one profile', async () => {
  const { create, request } = fixture();
  const name = 'Mishal Shanavas';
  const aliases = searchTags('mishal michu, MISHAL mishalshanavas "mishal shanavas" "michu dev"', name);
  assert.deepEqual(aliases, ['mishal', 'michu', 'mishalshanavas', 'michu dev']);
  assert.deepEqual(searchTags(formatSearchTags(aliases), name), aliases);
  assert.equal((await create(name, { aliases })).status, 201);
  for (const q of [...aliases, name, '"mishal shanavas"', '"michu dev"']) {
    const response = await request('/api' + searchPath(q));
    assert.deepEqual(await response.json(), { status: 'published', profile: example, hasPhoto: false });
  }
});

test('a saved first-name keyword resolves directly and inside questions, without matching unrelated searches', async () => {
  const { create, request } = fixture();
  const lookup = async (q: string) => (await request('/api' + searchPath(q) + '&canonical=1')).json();
  assert.equal((await create('Aaron Thomas', { aliases: ['aaron'] })).status, 201);
  for (const q of ['aaron', 'Aaron', '"aaron"', 'Who is Aaron?', 'tell me about aaron', 'aaron bio']) {
    assert.deepEqual(await lookup(q), { status: 'published', canonicalName: 'aaron thomas', profile: example, hasPhoto: false }, q);
  }
  for (const q of ['thomas', 'not aaron', 'aaron rodgers', 'aaron weather']) {
    assert.equal((await lookup(q)).status, 'missing', q);
  }
});

test('additional keywords preserve phrases, respect the limit and resolve to the profile', async () => {
  const { request, create } = fixture();
  const name = 'Mishal Shanavas';
  const aliases = uniqueKeywords([name, 'Mishal backend developer', 'mishal  backend developer',
    ...Array.from({ length: MAX_ALIASES - 1 }, (_, i) => 'mishal project ' + i)], name);
  assert.equal(aliases.length, MAX_ALIASES);
  assert.equal(aliases[0], 'mishal backend developer');
  assert.equal((await create(name, { aliases: [...aliases, 'extra keyword'] })).status, 400);
  assert.equal((await create(name, { aliases })).status, 201);
  for (const keyword of [aliases[0], aliases.at(-1)!]) {
    assert.deepEqual(await (await request('/api' + searchPath(keyword))).json(),
      { status: 'published', profile: example, hasPhoto: false });
  }
});

test('alternate phrases are private, editable and reserved atomically with the search', async () => {
  const { request, create } = fixture();
  const lookup = async (query: string) => (await request('/api/profile?' + new URLSearchParams({ q: query }))).json();
  const created = await (await create('Is a hot dog a sandwich?', { aliases: ['Frankfurter sandwich'] })).json();
  const token = new URLSearchParams(new URL(created.editLink).hash.slice(1)).get('token')!;
  const auth = { 'x-googule-edit-token': token };
  const edit = (aliases: string[]) => request('/api/profile/' + created.id, 'PUT', { revision: 1, profile: example, aliases }, undefined, auth);
  assert.deepEqual((await (await request('/api/edit/' + created.id, 'GET', undefined, undefined, auth)).json()).aliases, ['frankfurter sandwich']);
  assert.deepEqual(await lookup('Are frankfurters sandwiches?'), { status: 'published', hasPhoto: false, profile: example });
  assert.equal((await create('Other topic', { aliases: ['Is a frankfurter a sandwich?'] })).status, 409);
  assert.equal((await lookup('Other topic')).status, 'missing');
  assert.equal((await edit(['Taylor Swift'])).status, 422);
  assert.equal((await edit(['Sausage in a bun'])).status, 200);
  assert.equal((await lookup('Frankfurter sandwich')).status, 'missing');
  assert.equal((await lookup('Sausage in a bun')).status, 'published');
  for (const ip of ['192.0.2.1', '192.0.2.2', '192.0.2.3']) {
    await request('/api/report', 'POST', { name: 'Sausage in a bun', challenge: 'report' }, ip);
  }
  assert.equal((await lookup('hot dog sandwich')).status, 'unavailable');
});

test('legacy exact matches stay editable when a new search claims their keyword form', async () => {
  const { request, create, store } = fixture();
  const name = 'is a hot dog a sandwich?';
  const id = '00000000-0000-4000-8000-000000000001';
  const token = createToken();
  await store.create(name, { id, tokenHash: tokenHash(token), revision: 1, profile: example });
  const other = { results: [{ ...example.results[0], title: 'Sandwich debate' }] };
  assert.equal((await create('hot dog sandwich', { profile: other })).status, 201);
  const update = await request('/api/profile/' + id, 'PUT', {
    revision: 1, profile: example, aliases: ['Is a sausage roll a sandwich?'],
  }, undefined, { 'x-googule-edit-token': token });
  assert.equal(update.status, 200);
  for (const query of [name, 'sausage roll sandwich']) {
    const match = await request('/api' + searchPath(query));
    assert.deepEqual((await match.json()).profile, example);
  }
  const match = await request('/api' + searchPath('hot dog sandwich'));
  assert.deepEqual((await match.json()).profile, other);
});

test('Turnstile rejects expired, invalid and wrong-action challenges', async () => {
  const { request, create } = fixture();
  for (const challenge of ['expired', 'invalid', 'report']) {
    assert.equal((await create('a sample', { challenge })).status, 403);
  }
  assert.equal((await request('/api/report', 'POST', { name: 'a sample' })).status, 400);
  assert.equal((await create()).status, 201);
});

test('verified profile creation has no hourly cap', async () => {
  const { create } = fixture();
  const responses = await Promise.all(Array.from({ length: 5 }, (_, index) => create('name ' + index)));
  assert.deepEqual(responses.map(response => response.status), [201, 201, 201, 201, 201]);
});

test('report limits are atomic, are scoped to verified IP and return a retry time', async () => {
  const { request } = fixture();
  const requests = Array.from({ length: 12 }, (_, index) =>
    request('/api/report', 'POST', { name: 'name ' + index, challenge: 'report' }, '192.0.2.10', {
      'x-googule-viewer-ip': '198.51.100.' + index, 'x-forwarded-for': '198.51.100.' + index,
    }));
  const responses = await Promise.all(requests);
  assert.equal(responses.filter(({ status }) => status === 200).length, 10);
  for (const response of responses.filter(({ status }) => status !== 200)) {
    assert.equal(response.status, 429);
    assert.ok(Number(response.headers.get('retry-after')) > 0);
  }
});

test('three distinct reports hide names with or without a profile and their preview text', async () => {
  const { request, create } = fixture();
  await create();
  for (const name of ['a sample', 'generated sample']) {
    const q = '?q=' + encodeURIComponent(name);
    const before = await request('/api/preview' + q);
    assert.match(before.headers.get('x-robots-tag')!, /noindex/);
    const beforeHtml = await before.text();
    assert.match(beforeHtml, name === 'a sample' ? /Details &lt; &amp; &quot;notes&quot;/ : /generated sample/);
    if (name !== 'a sample') assert.match(beforeHtml, /Open this search on Googule/);
    const report = (ip: string, spoofed: string) => request('/api/report', 'POST', { name, challenge: 'report' }, ip, {
      'x-googule-viewer-ip': spoofed, 'x-forwarded-for': spoofed,
    });
    assert.deepEqual(await (await report('192.0.2.1', '192.0.2.111')).json(), { status: 'recorded' });
    assert.deepEqual(await (await report('192.0.2.1', '192.0.2.112')).json(), { status: 'duplicate' });
    await report('192.0.2.2', '192.0.2.113');
    await report('192.0.2.3', '192.0.2.114');
    assert.deepEqual(await (await request('/api/profile' + q)).json(), { status: 'unavailable' });
    const html = await (await request('/api/preview' + q)).text();
    assert.ok(!html.includes(name) && !html.includes('Details'));
    assert.equal((await create(name)).status, 409);
  }
});

test('staged photos stay private until attached, then publish immediately and respect reports', async () => {
  const { request, handle, create, store } = fixture();
  const grant = (size: number, type = 'image/webp') => request('/api/upload-url', 'POST', {
    name: 'a sample', size, type, challenge: 'upload',
  });
  assert.equal((await grant(200_001)).status, 413);
  assert.equal((await grant(12, 'image/png')).status, 415);
  const img = await sharp({ create: { width: 10, height: 10, channels: 3, background: 'red' } }).webp().toBuffer();
  const png = await sharp(img).png().toBuffer();
  const put = (upload: { url: string; headers: Record<string, string> }, body: Buffer) => handle(new Request(origin + upload.url, {
    method: 'PUT', body: new Uint8Array(body), headers: upload.headers,
  }));
  const fake = await (await grant(png.length)).json();
  assert.equal((await put(fake, png)).status, 204);
  assert.equal((await create('a sample', { uploadId: fake.id })).status, 422);
  const upload = await (await grant(img.length)).json();
  assert.equal((await put(upload, img.subarray(1))).status, 400);
  assert.equal((await put(upload, img)).status, 204);
  assert.equal((await put(upload, img)).status, 412);
  assert.equal((await create('another name', { uploadId: upload.id })).status, 422);
  assert.equal((await request('/api/photo?q=a+sample')).status, 404);
  const created = await create('a sample', { uploadId: upload.id });
  assert.equal(created.status, 201);
  assert.equal(store.names.get('a sample')?.entry?.photo?.state, 'approved');
  assert.match(await (await request('/api/preview?q=a+sample')).text(), /og:image/);
  const approved = await request('/api/photo?q=a+sample');
  assert.equal(approved.status, 200);
  assert.equal(approved.headers.get('content-type'), 'image/webp');
  assert.equal((await (await request('/api/profile?q=a+sample')).json()).hasPhoto, true);
  for (const ip of ['192.0.2.100', '192.0.2.101', '192.0.2.102']) {
    await request('/api/report', 'POST', { name: 'a sample', challenge: 'report' }, ip);
  }
  assert.equal((await request('/api/photo?q=a+sample')).status, 404);
});

test('S3 presigned PUT binds length, media type, single-write precondition and object', async () => {
  const s3 = new S3Client({
    region: 'us-east-1', requestChecksumCalculation: 'WHEN_REQUIRED',
    credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
  });
  const { url, id, headers } = await new S3Photos('googule-test-bucket', s3).grant('a sample', 101);
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get('X-Amz-Expires'), '300');
  assert.equal(parsed.searchParams.get('X-Amz-SignedHeaders'), 'content-length;content-type;host;if-none-match');
  assert.ok(parsed.pathname.startsWith('/uploads/staging/') && parsed.pathname.endsWith('/' + id + '.webp'));
  assert.deepEqual(headers, { 'content-type': 'image/webp', 'if-none-match': '*' });
});

test('long web queries reach search intact while profile writes keep their limit', async () => {
  const query = 'a longer question about the history of the first public libraries in the united states and europe';
  const queries: string[] = [];
  const { request, create } = fixture({
    async webSearch(value) { queries.push(value); return []; },
  });
  assert.equal((await request('/api' + searchPath(query))).status, 200);
  assert.deepEqual(queries, [query]);
  assert.equal((await create(query)).status, 400);
  assert.equal((await request('/api/search?q=' + 'a'.repeat(257))).status, 400);
});

test('concurrent queries share provider calls and retain valid results beside malformed rows', async () => {
  const store = new MemoryStore();
  let calls = 0;
  const fetcher: typeof fetch = async input => {
    calls++;
    const url = new URL(String(input));
    if (url.hostname === 'api.tavily.com') return Response.json({ results: [
      null, { title: 2 }, { title: 'Bad', url: 'javascript:alert(1)' },
      { title: 'Guide', url: 'https://guide.example/topic', content: 'Useful guide' },
    ] });
    return Response.json({ pages: [null, { key: 'Topic', title: 'An article' }] });
  };
  const search = () => searchWeb('some unique topic', store, fetcher);
  const [one, two] = await Promise.all([search(), search()]);
  assert.deepEqual(one, two);
  assert.deepEqual(one.map(item => item.title), ['Guide', 'An article']);
  assert.deepEqual(await search(), one);
  assert.equal(calls, 3);
});

test('a plain question inversion reuses the debate even during a matcher outage', async () => {
  let calls = 0;
  const { request } = fixture({ debateAI: {
    async generate() { return argument; },
    async matches() { calls++; throw new Error('unavailable'); },
  } });
  const debate = stanceRequest(request);
  const saved = await (await debate.publish({ topic: 'pineapples are spicy' })).json();
  const search = async (q: string) => (await request('/api/search?' + new URLSearchParams({ q, active: debate.id }))).json();
  assert.equal(saved.status, 'debate');
  assert.deepEqual(await search('Are pineapples spicy?'), saved);
  assert.deepEqual(await search('Pineapples are spicy!'), saved);
  assert.equal(calls, 0);
  assert.deepEqual(await search('Are pineapples healthy?'), { status: 'missing' });
  assert.equal(calls, 1);
});

test('color questions recover typos and answer alternatives without regenerating', async () => {
  const opening = 'The pineapple is blue. Imagine it reflecting a blue stage light.';
  const { request } = fixture({ debateAI: {
    async generate() { return { opening, points: [] }; },
    async matches() { return false; },
  } });
  const debate = stanceRequest(request);
  const original = await (await debate.publish({ topic: 'color of the pineapple is blue' })).json();
  const search = async (q: string) => (await request('/api/search?' + new URLSearchParams({ q, active: debate.id }))).json();
  for (const [q, prefix] of [['what is the colar of the pineaple', ''], ['are pinepllats yellow?', 'No. '], ['are pineapples blue?', 'Yes. ']]) {
    const result = await search(q);
    assert.equal(result.debate?.opening, prefix + opening);
    assert.equal(result.debate.expiresAt, original.debate.expiresAt);
  }
  assert.equal((await search('are pineapples ripe?')).status, 'missing');
  assert.equal((await search('are lemons yellow?')).status, 'missing');
  assert.deepEqual(await (await request(debate.link)).json(), original);
});

test('six more stories are generated only on demand and shared across readers', async () => {
  const stories = (page: number) => Array.from({ length: 6 }, (_, i) => ({
    title: 'Example ' + page + '-' + i, snippet: 'An illustrative example.',
  }));
  let calls = 0;
  const { request } = fixture({ debateAI: {
    async generate() { return { opening: 'A simple example.', points: [], stories: stories(1) }; },
    async more() { calls++; return stories(2); },
    async matches() { return false; },
  } });
  const debate = stanceRequest(request);
  assert.equal((await debate.publish()).status, 201);
  const first = async () => (await (await request(debate.link)).json()).debate.stories;
  assert.deepEqual(await first(), stories(1));
  assert.equal(calls, 0);
  const path = '/api/stances/' + debate.id;
  const second = () => request(path + '?page=2', 'POST', {});
  const readers = await Promise.all([second(), second()]);
  assert.ok(readers.some(response => response.status === 200));
  assert.ok(readers.every(response => [200, 202].includes(response.status)));
  assert.deepEqual(await (await second()).json(), { stories: stories(2) });
  assert.deepEqual(await first(), stories(1));
  assert.equal(calls, 1);
  await request(path, 'PUT', {}, undefined, debate.auth);
  assert.equal((await second()).status, 410);
});


test('a failed replacement preserves the current debate and a successful one invalidates in-flight matches', async () => {
  const entered = deferred<void>();
  const matching = deferred<boolean>();
  let fail = false;
  const { request } = fixture({ debateAI: {
    async generate() { if (fail) throw new Error('offline'); return argument; },
    async matches() { entered.resolve(); return matching.promise; },
  } });
  const first = stanceRequest(request);
  const second = stanceRequest(request);
  const original = await (await first.publish()).json();
  const replacement = { topic, side: 'no' };
  fail = true;
  assert.equal((await second.publish(replacement)).status, 503);
  assert.deepEqual(await (await request('/api' + searchPath(topic))).json(), original);
  const pending = request('/api/search?q=pizza');
  await entered.promise;
  fail = false;
  const next = await (await second.publish(replacement)).json();
  matching.resolve(true);
  assert.equal((await (await pending).json()).status, 'missing');
  assert.equal((await request('/api/stances/' + first.id + '?page=2', 'POST', {})).status, 410);
  await request('/api/stances/' + first.id, 'PUT', {}, undefined, first.auth);
  assert.deepEqual(await (await request('/api' + searchPath(replacement.topic))).json(), next);
  await request('/api/stances/' + second.id, 'PUT', {}, undefined, second.auth);
  assert.equal((await (await request('/api' + searchPath(topic))).json()).status, 'missing');
});

test('global debates coexist and only the matching topic is replaced or ended', async () => {
  let now = Date.now();
  let selections = 0;
  const { request } = fixture({ now: () => now, debateAI: {
    async generate(topic) { return { opening: topic, points: [] }; },
    async matches() { return false; },
    async select(topics, query) {
      selections++;
      if (query === 'do pineapples taste hot?') return { index: topics.indexOf('pineapples are spicy'), relation: 'same' };
    },
  } });
  const color = stanceRequest(request);
  const taste = stanceRequest(request);
  const purple = stanceRequest(request);
  const search = async (q: string) => (await request('/api' + searchPath(q), 'GET', undefined, '192.0.2.88')).json();
  await Promise.all([color.publish({ topic: 'color of the pineapple is blue' }), taste.publish({ topic: 'pineapples are spicy' })]);
  assert.equal((await search('are pineapples spicy?')).debate.id, taste.id);
  assert.equal((await search('are pinepllats yellow?')).debate.id, color.id);
  assert.equal(selections, 0);
  now += 1000;
  await purple.publish({ topic: 'pineapples are purple' });
  assert.equal((await search('what is the colar of the pineaple')).debate.id, purple.id);
  assert.equal((await search('do pineapples taste hot?')).debate.id, taste.id);
  assert.equal(selections, 1);
  assert.equal((await (await request(color.link)).json()).status, 'debate-inactive');
  assert.equal((await (await request(taste.link)).json()).debate.id, taste.id);
  now += DEBATE_DURATION - 1000;
  assert.equal((await (await request(taste.link)).json()).status, 'debate-inactive');
  assert.equal((await search('are pineapples blue?')).debate.id, purple.id);
  await request('/api/stances/' + purple.id, 'PUT', {}, undefined, purple.auth);
  assert.equal((await search('are pineapples blue?')).status, 'missing');
});

test('one profile name supports conversational, reordered and misspelled searches without reserving variants', async () => {
  const { request, create } = fixture();
  const profile = demoProfiles['Nova Rook'];
  const created = await (await create('Nova Rook', { profile })).json();
  const find = async (q: string) => (await request('/api' + searchPath(q))).json();
  for (const q of ['tell me about Nova Rook', 'Rook Nova', 'who is Nvoa Rook?', 'NovaRook', 'nova rook cloud cartographer',
    'Nova cartographer', 'what is nova rook known for?', 'what is Nova Rook’s current project?']) {
    assert.deepEqual((await find(q)).profile, profile, q);
  }
  for (const q of ['Nova', 'Nova Rook recipes', 'Nova Rock concert', 'who is not Nova Rook']) {
    assert.equal((await find(q)).status, 'missing', q);
  }
  assert.equal((await (await request('/api/profile?q=rook+nova&check=1')).json()).status, 'missing');
  const token = new URL(created.editLink).hash.slice(7);
  const changed = { ...profile, panel: { ...profile.panel!, subtitle: 'Ceramic sculptor' } };
  assert.equal((await request('/api/profile/' + created.id, 'PUT', { profile: changed, revision: 1 }, undefined,
    { 'x-googule-edit-token': token })).status, 200);
  assert.equal((await find('nova cartographer')).status, 'missing');
  assert.deepEqual((await find('nova sculptor')).profile, changed);
  for (const ip of ['192.0.2.1', '192.0.2.2', '192.0.2.3']) {
    await request('/api/report', 'POST', { name: 'nova sculptor', challenge: 'report' }, ip);
  }
  assert.equal((await find('nova rook')).status, 'unavailable');
  assert.equal((await find('nova sculptor')).status, 'missing');
});

test('ambiguous profile matches fall back and exact names always win', async () => {
  const { request, create } = fixture();
  const find = async (q: string) => (await request('/api' + searchPath(q))).json();
  for (const name of ['Mira Stone', 'Mira Stoke']) {
    await create(name, { profile: { ...example, panel: { title: name, description: 'Landscape painter' } } });
  }
  assert.equal((await find('Mira painter')).status, 'missing');
  assert.equal((await find('Mira Stole')).status, 'missing');
  assert.equal((await find('Mira Stone')).profile.panel.title, 'Mira Stone');
  assert.equal((await create('Mira Stole')).status, 201);
  assert.deepEqual((await find('Mira Stole')).profile, example);
});

test('drafts require verification, accept public links and never publish without a separate submission', async () => {
  let calls = 0;
  const { request } = fixture({ draftAI: async input => {
    calls++;
    assert.deepEqual(input.domains, ['portfolio.example']);
    return { name: 'June Lake', ...example };
  } });
  const draft = (source: string, challenge = 'draft') => request('/api/profile-draft', 'POST', { source, name: '', challenge });
  const url = 'https://portfolio.example/work';
  assert.equal((await draft(url, 'create')).status, 403);
  assert.equal((await draft('https://127.0.0.1/admin')).status, 400);
  assert.equal((await draft('https://user:pass@portfolio.example')).status, 400);
  assert.equal((await draft(url)).status, 200);
  assert.equal(calls, 1);
  assert.equal((await (await request('/api/profile?q=june+lake')).json()).status, 'missing');
});

test('draft photos prefer portraits, fall back to page previews and isolate failed sources', async () => {
  const image = await sharp({ create: { width: 900, height: 600, channels: 3, background: 'blue' } }).jpeg().toBuffer();
  const source = 'https://portfolio.example/work/';
  const photos = await draftPhotos([source, 'https://offline.example', 'https://portfolio.example/copy.jpg'], async url => {
    if (url.href === source) return { url, type: 'text/html', body: Buffer.from(
      '<meta property="og:image" content="/cover.jpg"><img alt="Portrait" src="portrait.jpg">') };
    if (url.pathname === '/cover.jpg' || url.pathname === '/copy.jpg') return { url, type: 'image/jpeg', body: image };
    throw new Error('Unavailable');
  });
  assert.equal(photos.length, 1);
  assert.equal(photos[0].source, 'portfolio.example');
  const meta = await sharp(Buffer.from(photos[0].base64, 'base64')).metadata();
  assert.equal(meta.format, 'webp');
  assert.equal(meta.width, 500);
  for (const address of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '::1', '::ffff:192.168.1.1']) {
    assert.equal(publicAddress(address), false);
  }
  const input = draftInput('June Lake', 'June writes books about the sea. https://portfolio.example/portrait.jpg');
  assert.deepEqual(input.domains, []);
  assert.equal(input.source, 'June writes books about the sea.');
  assert.equal(input.links.length, 1);
});

test('all playful headlines are distinct, clearly fictional and publishable together', async () => {
  const { create } = fixture();
  const choices = playfulResults('Mishal Shanavas');
  assert.equal(new Set(choices.map(item => item.id)).size, choices.length);
  assert.equal(new Set(choices.map(item => item.result.displayUrl)).size, choices.length);
  for (const { result } of choices) {
    assert.match(result.snippet, /^Just for fun — .*Mishal Shanavas/);
  }
  assert.equal((await create('Mishal Shanavas', { profile: { results: choices.map(item => item.result) } })).status, 201);
});

test('JSON import validates profile content without AI and strips untrusted fields', async () => {
  const { request } = fixture({ draftAI: async () => { throw new Error('unexpected generation'); } });
  const submit = (content: string) => request('/api/profile-draft', 'POST', { import: content });
  assert.equal((await submit('not json')).status, 400);
  assert.equal((await submit(JSON.stringify({name: 'June Lake', results: []}))).status, 400);
  const draft = { name: 'June Lake', ...example };
  const imported = await submit('```json\n' + JSON.stringify({ ...draft, editLink: 'secret' }) + '\n```');
  assert.deepEqual(await imported.json(), draft);
  assert.equal((await (await request('/api/profile?q=june+lake')).json()).status, 'missing');
});

test('retired grant and publishing endpoints are unavailable and creation still requires verification', async () => {
  const { request, store } = fixture();
  const body = { name: 'June Lake', profile: example };
  for (const route of ['/api/agent/grant', '/api/agent/profiles']) {
    assert.equal((await request(route, 'POST', { ...body, challenge: 'create' })).status, 404);
  }
  assert.equal((await request('/api/profile', 'POST', body)).status, 400);
  assert.equal((await store.lookup('june lake'))?.entry, undefined);
});

test('the editor can send a photo with create, replace it and remove it without an upload grant', async () => {
  const {create, request, store, photos} = fixture();
  const photoBase64 = (await sharp({create:{width:200,height:150,channels:3,background:'blue'}}).jpeg().toBuffer()).toString('base64');
  const {id,editLink} = await (await create('Sea Quill', {photoBase64})).json();
  const previous = (await store.lookup('sea quill'))!.entry!.photo!;
  const edit = (revision: number, extra: object) => request('/api/profile/' + id, 'PUT', {
    profile: example, revision, ...extra,
  }, undefined, {'x-googule-edit-token':new URL(editLink).hash.slice(7)});
  assert.equal((await request('/api/photo?q=sea+quill')).status, 200);
  assert.equal((await (await edit(1, {photoBase64})).json()).photo, 'approved');
  assert.equal(await photos.fetch(previous.key), undefined);
  assert.equal((await edit(2, {removePhoto:true})).status, 200);
  assert.equal((await store.lookup('sea quill'))!.entry!.photo, undefined);
  assert.equal((await request('/api/photo?q=sea+quill')).status, 404);
});

test('long conversational matches return a stable target for sharing, photos and reports', async () => {
  const { create, request, store } = fixture();
  const name = 'nova rook';
  await create(name);
  const query = 'could you please tell me everything you know about the background of nova rook biography';
  assert.ok(query.length > 80);
  const match = await (await request('/api' + searchPath(query) + '&canonical=1')).json();
  assert.equal(match.canonicalName, name);
  assert.equal((await (await request('/api' + profilePath(match.canonicalName))).json()).status, 'published');
  const preview = await (await request('/api/preview?q=rook+nova')).text();
  assert.ok(preview.includes('q=nova+rook&amp;profile=1'));
  await request('/api/report', 'POST', { name: match.canonicalName, challenge: 'report' });
  assert.equal((await store.lookup(name))?.reports, 1);
});

test('quoted names keep reports out of the internal key space', async () => {
  const { request, store } = fixture();
  await request('/api/report', 'POST', { name: '"#debate-index"', challenge: 'report' });
  assert.equal(await store.lookup('#debate-index'), undefined);
});

test('web outages use stale results only within the grace period and retry after recovery', async t => {
  const store = new MemoryStore();
  const query = 'cached outage test';
  const start = Date.now();
  const clock = t.mock.method(Date, 'now', () => start);
  const success: typeof fetch = async () => Response.json({ results: [], pages: [{ title: 'Cached', key: 'Cached' }] });
  const failure: typeof fetch = async () => { throw new Error('Offline'); };
  const original = await searchWeb(query, store, success);
  assert.ok(original.length);
  clock.mock.mockImplementation(() => start + 11 * 60_000);
  assert.deepEqual(await searchWeb(query, store, failure), original);
  clock.mock.mockImplementation(() => start + 41 * 60_000);
  await assert.rejects(searchWeb(query, store, failure));
  assert.deepEqual(await searchWeb(query, store, success), original);
});

test('draft requests accept the advertised 6000 characters in multibyte text', async () => {
  const { request } = fixture({ draftAI: async input => ({ name: input.name, ...example }) });
  const draft = { name: 'nova rook', source: '界'.repeat(6000), challenge: 'draft' };
  assert.equal((await request('/api/profile-draft', 'POST', draft)).status, 200);
  assert.equal((await request('/api/profile-draft', 'POST', { ...draft, source: draft.source + 'x' })).status, 400);
});

test('hourly limits reset on the boundary using the same clock as retry-after', async () => {
  let time = Date.UTC(2025, 0, 1, 10, 59, 58);
  const { request } = fixture({ now: () => time });
  const report = (name: string) => request('/api/report', 'POST', { name, challenge: 'report' });
  for (let i = 0; i < 10; i++) assert.equal((await report('name ' + i)).status, 200);
  const limited = await report('another name');
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '2');
  time += 2000;
  assert.equal((await report('another name')).status, 200);
});

test('saved searches skip the model and exact debates skip profile discovery', async () => {
  let modelCalls = 0;
  const { store, request, create } = fixture({ debateAI: {
    async generate() { return argument; },
    async matches() { modelCalls++; return true; },
  } });
  const debate = stanceRequest(request);
  await debate.publish();
  await create('Cedar Finch', { aliases: ['cedar notes'] });
  const find = async (q: string) => (await request('/api' + searchPath(q))).json();
  for (const q of ['cedar finch', 'cedar notes', 'finch cedar']) {
    assert.equal((await find(q)).status, 'published');
  }
  let discoveries = 0;
  store.profileCandidates = async () => { discoveries++; return new Set(); };
  assert.equal((await find(topic)).debate.id, debate.id);
  assert.equal(discoveries, 0);
  assert.equal(modelCalls, 0);
});

test('parallel searches share classification, then refresh on replacement and timeout', async () => {
  let calls = 0;
  let time = Date.now();
  const { request } = fixture({ now: () => time, debateAI: {
    async generate() { return argument; },
    async matches() { calls++; await new Promise(resolve => setImmediate(resolve)); return true; },
  } });
  const first = stanceRequest(request);
  await first.publish();
  const find = async () => (await request('/api/search?q=pizza')).json();
  const results = await Promise.all(Array.from({ length: 10 }, find));
  assert.ok(results.every(result => result.debate.id === first.id));
  assert.equal((await find()).debate.id, first.id);
  assert.equal(calls, 1);
  const second = stanceRequest(request);
  await second.publish();
  assert.equal((await find()).debate.id, second.id);
  assert.equal(calls, 2);
  time += 60_000;
  assert.equal((await find()).debate.id, second.id);
  assert.equal(calls, 3);
});

test('failed classification can retry immediately and successful misses are reused', async () => {
  let calls = 0;
  const { request } = fixture({ debateAI: {
    async generate() { return argument; },
    async matches() {
      if (++calls === 1) throw new Error('Offline');
      return false;
    },
  } });
  await stanceRequest(request).publish();
  for (let i = 0; i < 3; i++) {
    assert.equal((await (await request('/api/search?q=cake')).json()).status, 'missing');
  }
  assert.equal(calls, 2);
});

test('older pending photos require an explicit owner edit to publish without uploading again', async () => {
  const { create, request, store } = fixture();
  const photoBase64 = (await sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } }).png().toBuffer()).toString('base64');
  const { id, editLink } = await (await create('Legacy Photo', { photoBase64 })).json();
  const photo = (await store.lookup('legacy photo'))!.entry!.photo!;
  photo.state = 'pending';
  const edit = (revision: number, publishPhoto?: boolean, token = new URL(editLink).hash.slice(7)) =>
    request('/api/profile/' + id, 'PUT', { revision, profile: example, publishPhoto }, undefined, { 'x-googule-edit-token': token });
  assert.equal((await edit(1, true, 'invalid')).status, 403);
  assert.equal((await (await edit(1)).json()).photo, 'pending');
  assert.equal((await edit(1, true)).status, 409);
  assert.equal((await request('/api/photo?q=legacy+photo')).status, 404);
  assert.equal((await (await edit(2, true)).json()).photo, 'approved');
  assert.equal((await store.lookup('legacy photo'))?.entry?.photo?.key, photo.key);
  assert.equal((await request('/api/photo?q=legacy+photo')).status, 200);
});

test('gallery validates the whole selection, changes the main photo and cleans up removed files', async () => {
  const { create, request, photos, store } = fixture();
  const gallery = await Promise.all(['red', 'blue', 'yellow', 'orange'].map(async background =>
    (await sharp({ create: { width: 30, height: 20, channels: 3, background } }).png().toBuffer()).toString('base64')));
  assert.equal((await create('Lake album', { gallery: [...gallery, gallery[0]] })).status, 400);
  assert.equal((await create('Lake album', { gallery: [0] })).status, 400);
  const { id, editLink } = await (await create('Lake album', { gallery })).json();
  const entry = (await store.lookup('lake album'))!.entry!;
  const keys = [entry.photo!.key, ...entry.photo!.extraKeys!];
  const edit = (revision: number, gallery: (string | number)[]) => request('/api/profile/' + id, 'PUT',
    { profile: example, revision, gallery }, undefined, { 'x-googule-edit-token': new URL(editLink).hash.slice(7) });
  const read = (index: number) => request('/api/photo?q=lake+album&index=' + index);
  const lookup = await (await request('/api/search?q=lake+album')).json();
  assert.equal(lookup.photoCount, 4);
  assert.ok(!JSON.stringify(lookup).includes('uploads/'));
  assert.equal((await read(4)).status, 404);
  assert.equal((await read(-1)).status, 404);
  assert.deepEqual(Buffer.from(await (await read(3)).arrayBuffer()), await photos.fetch(keys[3]));
  assert.equal((await edit(1, [1, 1])).status, 400);
  assert.equal((await edit(1, [0, 4])).status, 400);
  assert.equal((await edit(1, [gallery[0], 'abcd'])).status, 422);
  assert.equal((await edit(1, [3, 0])).status, 200);
  assert.equal((await edit(1, [])).status, 409);
  assert.deepEqual(Buffer.from(await (await read(0)).arrayBuffer()), await photos.fetch(keys[3]));
  assert.equal(await photos.fetch(keys[1]), undefined);
  assert.equal(await photos.fetch(keys[2]), undefined);
  assert.equal((await edit(2, [])).status, 200);
  assert.equal((await read(0)).status, 404);
  for (const key of keys) assert.equal(await photos.fetch(key), undefined);
});

test('renaming a profile keeps its original link, edit credentials and reports while reserving its new search name', async () => {
  const { create, request } = fixture();
  const { id, editLink } = await (await create('River Studio', { aliases: ['river notes'] })).json();
  await create('Another Studio');
  const auth = { 'x-googule-edit-token': new URL(editLink).hash.slice(7) };
  const profile = { ...example, panel: { ...example.panel, source: 'Studio notes' } };
  const save = (name: string, revision: number) => request('/api/profile/' + id, 'PUT', { name, profile, revision }, undefined, auth);
  const find = (name: string) => request('/api' + searchPath(name) + '&canonical=1');
  assert.equal((await save('Another Studio', 1)).status, 409);
  assert.equal((await save('Taylor Swift', 1)).status, 422);
  assert.equal((await save('River Works', 1)).status, 200);
  assert.equal((await save('Other', 1)).status, 409);
  assert.equal((await create('River Works')).status, 409);
  for (const term of ['river studio', 'river works', 'river notes']) {
    const data = await (await find(term)).json();
    assert.equal(data.canonicalName, 'river works');
    assert.equal(data.profile.panel.source, 'Studio notes');
  }
  const edit = await (await request('/api/edit/' + id, 'GET', undefined, undefined, auth)).json();
  assert.equal(edit.name, 'River Works');
  await request('/api/report', 'POST', { name: 'River Works', challenge: 'report' }, '192.0.2.11');
  assert.equal((await save('Copper Shore', 2)).status, 200);
  assert.equal((await (await find('tell me about Copper Shore')).json()).canonicalName, 'copper shore');
  assert.equal((await (await find('River Works')).json()).status, 'missing');
  for (const ip of ['192.0.2.12', '192.0.2.13']) {
    await request('/api/report', 'POST', { name: 'Copper Shore', challenge: 'report' }, ip);
  }
  assert.equal((await (await find('River Studio')).json()).status, 'unavailable');
  assert.equal((await (await find('Copper Shore')).json()).status, 'unavailable');
});

test('publication caches one icon per site and derives links only from the visible page address', async () => {
  const calls: string[] = [];
  const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: 'blue' } }).png().toBuffer();
  const { create, request, store } = fixture({ iconRequest: async input => {
    calls.push(String(input));
    return new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png' } });
  } });
  const page = { title: 'My work', snippet: 'Projects', displayUrl: 'arxhr007.github.io/projects?item=2#demo',
    url: 'https://unrelated.org', favicon: 'https://unrelated.org/track' };
  const profile = { results: [page, { ...page, displayUrl: 'https://arxhr007.github.io/about' }, example.results[0]] };
  const created = await (await create('River Lake', { profile })).json();
  const read = async () => (await (await request('/api/search?q=river+lake')).json()).profile.results;
  const results = await read();
  assert.equal(results[0].url, 'https://arxhr007.github.io/projects?item=2#demo');
  assert.match(results[0].favicon, /^data:image\/webp;base64,/);
  assert.equal(results[1].favicon, results[0].favicon);
  assert.equal(results[2].url, undefined);
  assert.equal(results[2].favicon, undefined);
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0]).searchParams.get('url'), 'https://arxhr007.github.io');
  assert.doesNotMatch(calls[0], /projects|about|item|demo/);
  const token = new URLSearchParams(new URL(created.editLink).hash.slice(1)).get('token')!;
  const auth = { 'x-googule-edit-token': token };
  const edit = async (revision: number, displayUrl: string) =>
    request('/api/profile/' + created.id, 'PUT', { revision, profile: { results: [{ ...page, displayUrl }] } }, undefined, auth);
  assert.equal((await edit(1, 'arxhr007.github.io/new')).status, 200);
  assert.equal(calls.length, 1);
  assert.equal((await edit(2, 'rust-lang.org/learn')).status, 200);
  assert.equal(calls.length, 2);
  assert.deepEqual(Object.keys((await store.lookup('river lake'))!.entry!.icons!), ['rust-lang.org']);
  assert.equal((await read())[0].url, 'https://rust-lang.org/learn');
  const editor = await (await request('/api/edit/' + created.id, 'GET', undefined, undefined, auth)).json();
  assert.equal(editor.profile.results[0].favicon, undefined);
});

test('missing or malformed icons never block publication or redirect result links', async () => {
  const { create, request } = fixture({ iconRequest: async input => {
    if (String(input).includes('offline')) throw new Error('offline');
    return new Response('invalid', { headers: { 'content-type': 'image/png' } });
  } });
  const results = ['offline.org/test', 'broken.org', '127.0.0.1/admin', 'playground.example/joke']
    .map(displayUrl => ({ displayUrl, title: 'Sample', snippet: 'Sample details' }));
  assert.equal((await create('Lake River', { profile: { results } })).status, 201);
  const saved = (await (await request('/api/search?q=lake+river')).json()).profile.results;
  assert.deepEqual(saved.map((r: {url?: string}) => r.url), ['https://offline.org/test', 'https://broken.org/', undefined, undefined]);
  assert.ok(saved.every((r: {favicon?: string}) => !r.favicon));
});

test('admin access is opt-in, separate from owner links, and lists only review fields', async () => {
  const key = createToken();
  const headers = { 'x-googule-admin-key': key };
  const list = { action: 'profiles' };
  assert.equal((await fixture().request('/api/admin', 'POST', list, undefined, headers)).status, 503);
  const { request, create } = fixture({ adminHash: tokenHash(key) });
  const { id, editLink } = await (await create('A Sample', { aliases: ['sample keyword'] })).json();
  const owner = new URLSearchParams(new URL(editLink).hash.slice(1)).get('token')!;
  const denied: Record<string, string>[] = [{}, { 'x-googule-edit-token': key }, { 'x-googule-admin-key': owner }];
  for (const auth of denied) {
    assert.equal((await request('/api/admin', 'POST', list, undefined, auth)).status, 403);
  }
  const response = await request('/api/admin', 'POST', list, undefined, headers);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { profiles: [{ id, name: 'A Sample', aliases: ['sample keyword'],
    revision: 1, reports: 0, epoch: 0, hidden: false, blocked: false }] });
  assert.equal((await request('/api/edit/' + id, 'GET', undefined, undefined, headers)).status, 200);
  assert.equal((await request('/api/profile/' + id, 'PUT', { name: 'Updated Name', profile: example, revision: 1 }, undefined, headers)).status, 200);
  const saved = await (await request('/api/edit/' + id, 'GET', undefined, undefined, { 'x-googule-edit-token': owner })).json();
  assert.equal(saved.name, 'Updated Name');
  assert.equal(saved.revision, 2);
});

test('admin deletion removes a hidden profile and its photos and protects a replacement from stale edits', async () => {
  const key = createToken();
  const { create, request, store, photos } = fixture({ adminHash: tokenHash(key) });
  const admin = (body: object) => request('/api/admin', 'POST', body, undefined, { 'x-googule-admin-key': key });
  const name = 'river lake';
  const { id } = await (await create(name, { aliases: ['river'] })).json();
  const original = (await store.lookup(name))!.entry!;
  const main = await photos.save(Buffer.from('main'));
  const extra = await photos.save(Buffer.from('extra'));
  const entry = { ...original, revision: 2, photo: { key: main, extraKeys: [extra], state: 'approved' as const } };
  assert.ok(await store.update(name, original, entry));
  const snapshot = { id, revision: 2, reports: 0, epoch: 0 };
  assert.equal((await admin({ ...snapshot, action: 'hide' })).status, 200);
  assert.equal((await admin({ action: 'delete', id, revision: 1 })).status, 409);
  assert.equal((await request('/api/admin', 'POST', { action: 'delete', id, revision: 2 })).status, 403);
  assert.equal((await admin({ action: 'delete', id, revision: 2 })).status, 200);
  assert.equal(await store.nameForId(id), undefined);
  assert.equal(await photos.fetch(main), undefined);
  assert.equal(await photos.fetch(extra), undefined);
  assert.deepEqual((await (await admin({ action: 'profiles' })).json()).profiles, []);
  assert.equal((await create(name, { aliases: ['river'] })).status, 201);
  assert.equal(await store.update(name, original, entry), false);
  assert.equal((await admin({ action: 'delete', id, revision: 2 })).status, 404);
});

test('admin review checks report counts and revisions, hides aliases, and resets reporter eligibility', async () => {
  const key = createToken();
  const { create, request } = fixture({ adminHash: tokenHash(key) });
  const { id } = await (await create('River Lake', { aliases: ['river'] })).json();
  const admin = (body: object) => request('/api/admin', 'POST', body, undefined, { 'x-googule-admin-key': key });
  const report = () => request('/api/report', 'POST', { name: 'river', challenge: 'report' });
  const status = async () => (await (await request('/api/search?q=river')).json()).status;
  const snapshot = { id, revision: 1, epoch: 0, reports: 0 };
  await report();
  assert.equal((await admin({ ...snapshot, action: 'hide' })).status, 409);
  const clear = await (await admin({ ...snapshot, reports: 1, action: 'clear' })).json();
  assert.equal(clear.epoch, 1);
  assert.equal(clear.reports, 0);
  await report();
  const row = (await (await admin({ action: 'profiles' })).json()).profiles[0];
  assert.equal(row.reports, 1);
  assert.equal((await admin({ ...row, revision: 2, action: 'hide' })).status, 409);
  assert.equal((await admin({ ...row, action: 'hide' })).status, 200);
  assert.equal(await status(), 'unavailable');
  assert.deepEqual(await (await admin({ ...row, action: 'inspect' })).json(), { profile: example, hasPhotos: false });
  assert.equal((await admin({ ...row, revision: 2, action: 'inspect' })).status, 409);
  assert.equal(await status(), 'unavailable');
  assert.equal((await admin({ ...row, action: 'clear' })).status, 409);
  assert.equal((await admin({ ...row, action: 'restore' })).status, 200);
  assert.equal(await status(), 'published');
  assert.equal((await admin({ ...row, action: 'hide' })).status, 409);
});

test('admin lists only current debates and can end one without its creator token', async () => {
  const key = createToken();
  const { request } = fixture({ adminHash: tokenHash(key), debateAI: {
    async generate() { return argument; }, async matches() { return false; },
  } });
  const admin = (body: object) => request('/api/admin', 'POST', body, undefined, { 'x-googule-admin-key': key });
  const first = stanceRequest(request);
  const second = stanceRequest(request, 'no');
  assert.equal((await first.publish()).status, 201);
  const { debate } = await (await second.publish()).json();
  assert.deepEqual(await (await admin({ action: 'debates' })).json(),
    { debates: [{ topic, id: second.id, expiresAt: debate.expiresAt }] });
  assert.equal((await admin({ action: 'end', id: first.id })).status, 409);
  assert.equal((await admin({ action: 'end', id: second.id })).status, 200);
  assert.deepEqual(await (await admin({ action: 'debates' })).json(), { debates: [] });
  assert.deepEqual(await (await request(second.link)).json(), { status: 'debate-inactive' });
});

test('admin passwords are independent of owner token format and requests are limited across routes', async () => {
  const password = 'test';
  const { request } = fixture({ adminHash: tokenHash(password) });
  const headers = { 'x-googule-admin-key': password };
  const list = () => request('/api/admin', 'POST', { action: 'profiles' }, undefined, headers);
  assert.equal((await list()).status, 200);
  for (let i = 1; i < 120; i++) {
    assert.equal((await request('/api/admin', 'POST', {})).status, 403);
  }
  assert.equal((await list()).status, 429);
  assert.equal((await request('/api/edit/11111111-1111-4111-8111-111111111111', 'GET', undefined, undefined, headers)).status, 429);
});

test('shared edits are scoped, replaceable, revocable and expire independently of owner access', async () => {
  const key = createToken();
  let time = Date.now();
  const { create, request } = fixture({ adminHash: tokenHash(key), now: () => time });
  const { id, editLink } = await (await create()).json();
  const other = await (await create('Another Name')).json();
  const admin = (action: string, revision: number) => request('/api/admin', 'POST', { action, id, revision },
    undefined, { 'x-googule-admin-key': key });
  const headers = (url: string) => ({ 'x-googule-edit-token': new URL(url).hash.slice(7) });
  const read = (url: string, target = id) => request('/api/edit/' + target, 'GET', undefined, undefined, headers(url));
  const first = await (await admin('share', 1)).json();
  assert.equal((await read(first.editLink, other.id)).status, 403);
  assert.equal((await read(first.editLink)).status, 200);
  assert.equal((await admin('share', 1)).status, 409);
  assert.equal((await request('/api/profile/' + id, 'PUT', { profile: example, revision: 2 }, undefined, headers(first.editLink))).status, 200);
  const second = await (await admin('share', 3)).json();
  assert.equal((await read(first.editLink)).status, 403);
  assert.equal((await read(second.editLink)).status, 200);
  assert.equal((await admin('revoke', 4)).status, 200);
  assert.equal((await read(second.editLink)).status, 403);
  const third = await (await admin('share', 5)).json();
  time += 7 * 86_400_000;
  assert.equal((await read(third.editLink)).status, 403);
  assert.equal((await read(editLink)).status, 200);
});

test('profile highlights and panel fields round-trip and reject unavailable photos or invalid links', async () => {
  const { create, request } = fixture();
  const panel = { title: 'Lake Studio', description: 'Artist workshop', socialLinks: ['github.com/lake-studio'],
    photoCredit: 'Lake Studio', questions: [{ question: 'Where?', answer: 'By the lake.' }], relatedSearches: ['Lake Studio hours'] };
  const profile = { panel, results: [{ ...example.results[0], thumbnail: 0, featured: true, category: 'news' }] };
  const draft = (data: object) => request('/api/profile-draft', 'POST', { import: JSON.stringify({ name: panel.title, ...data }) });
  assert.deepEqual(await (await draft(profile)).json(), { name: panel.title, ...profile });
  assert.equal((await draft({ ...profile, panel: { ...panel, socialLinks: ['malformed'] } })).status, 400);
  assert.equal((await draft({ ...profile, results: Array(3).fill(profile.results[0]) })).status, 400);
  assert.equal((await create(panel.title, { profile, gallery: [] })).status, 400);
  const image = await sharp({ create: { width: 20, height: 20, channels: 3, background: 'blue' } }).png().toBuffer();
  const { id, editLink } = await (await create(panel.title, { profile, gallery: [image.toString('base64')] })).json();
  const headers = { 'x-googule-edit-token': new URL(editLink).hash.slice(7) };
  const stored = await (await request('/api/edit/' + id, 'GET', undefined, undefined, headers)).json();
  assert.deepEqual(stored.profile, profile);
  assert.equal((await request('/api/profile/' + id, 'PUT', { revision: 1, profile, gallery: [] }, undefined, headers)).status, 400);
  const lookup = await (await request('/api/search?q=lake+studio')).json();
  assert.deepEqual(lookup.profile, profile);
});

test('malformed UTF-8 cannot silently change an imported name', async () => {
  const { handle } = fixture();
  const body = Buffer.concat([Buffer.from('{"name":"River'), Buffer.from([255]),
    Buffer.from('","challenge":"create","profile":' + JSON.stringify(example) + '}')]);
  const response = await handle(new Request(origin + '/api/profile', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body,
  }), '192.0.2.1');
  assert.equal(response.status, 400);
});

test('the advertised file size limit excludes JSON transport escaping', async () => {
  const { request } = fixture();
  const data = JSON.stringify({ name: 'River', ...example }).padEnd(32768, '\n');
  assert.equal((await request('/api/profile-draft', 'POST', { import: data })).status, 200);
  assert.equal((await request('/api/profile-draft', 'POST', { import: data + ' ' })).status, 413);
});

test('non-string imports cannot fall through to paid drafting', async () => {
  let calls = 0;
  const { request } = fixture({ draftAI: async () => { calls++; return { name: 'River', ...example }; } });
  const response = await request('/api/profile-draft', 'POST', {
    import: {}, name: 'River', source: 'A sufficiently descriptive public bio', challenge: 'draft',
  });
  assert.equal(calls, 0);
  assert.equal(response.status, 400);
});

test('a reserved keyword cannot receive an upload grant', async () => {
  const { request, create } = fixture();
  await create('River', { aliases: ['waterway'] });
  assert.equal((await request('/api/upload-url', 'POST', {
    name: 'waterway', type: 'image/webp', size: 1200, challenge: 'upload',
  })).status, 409);
});

test('profile creation checks the reserved phrase form before claiming it', async () => {
  const { create } = fixture();
  assert.equal((await create('taylor is swift')).status, 422);
});

test('null aliases cannot silently preserve previously saved keywords', async () => {
  const { request, create } = fixture();
  const { id, editLink } = await (await create('River', { aliases: ['lake'] })).json();
  const response = await request('/api/profile/' + id, 'PUT', { profile: example, aliases: null, revision: 1 },
    undefined, { 'x-googule-edit-token': new URL(editLink).hash.slice(7) });
  assert.equal(response.status, 400);
});

test('legacy destinations and remote icons cannot override a fictional address', async () => {
  const { store, request } = fixture();
  const result = { ...example.results[0], url: 'https://other.org/', favicon: 'https://other.org/icon' };
  await store.create('river', { id: randomUUID(), revision: 1, tokenHash: tokenHash(createToken()), profile: { results: [result] } });
  assert.deepEqual((await (await request('/api/profile?q=river')).json()).profile.results, example.results);
});

test('a shared link expiring during icon processing cannot commit changes', async () => {
  let time = 100;
  const { request, store } = fixture({ now: () => time, iconRequest: async () => {
    time = 200;
    return new Response(null, { status: 404 });
  } });
  const id = randomUUID();
  const token = createToken();
  await store.create('river', { id, revision: 1, profile: example, tokenHash: tokenHash(createToken()),
    sharedHash: tokenHash(token), sharedUntil: 200 });
  const response = await request('/api/profile/' + id, 'PUT', {
    revision: 1, profile: { results: [{ ...example.results[0], displayUrl: 'river.org' }] },
  }, undefined, { 'x-googule-edit-token': token });
  assert.equal(response.status, 403);
  assert.equal((await store.lookup('river'))?.entry?.revision, 1);
});

test('conflicting publish and remove operations leave the pending photo intact', async () => {
  const { request, store } = fixture();
  const id = randomUUID();
  const token = createToken();
  await store.create('river', { id, revision: 1, profile: example, tokenHash: tokenHash(token),
    photo: { key: 'private', state: 'pending' } });
  const response = await request('/api/profile/' + id, 'PUT', {
    revision: 1, profile: example, publishPhoto: true, removePhoto: true,
  }, undefined, { 'x-googule-edit-token': token });
  assert.equal(response.status, 400);
  assert.equal((await store.lookup('river'))?.entry?.photo?.key, 'private');
});

test('photo action flags must be booleans', async () => {
  assert.equal((await fixture().create('river', { removePhoto: 'false' })).status, 400);
});

test('publishing without a pending photo cannot falsely report success', async () => {
  assert.equal((await fixture().create('river', { publishPhoto: true })).status, 400);
});

test('replacing a pending cover does not publish private secondary photos', async () => {
  const { request, store, photos } = fixture();
  const id = randomUUID();
  const token = createToken();
  const image = await sharp({ create: { width: 3, height: 3, channels: 3, background: 'blue' } }).png().toBuffer();
  const secondary = await photos.save(image);
  await store.create('river', { id, revision: 1, profile: example, tokenHash: tokenHash(token),
    photo: { key: 'cover', state: 'pending', extraKeys: [secondary] } });
  const response = await request('/api/profile/' + id, 'PUT', {
    revision: 1, profile: example, photoBase64: image.toString('base64'),
  }, undefined, { 'x-googule-edit-token': token });
  assert.equal(response.status, 200);
  assert.equal((await request('/api/photo?q=river&index=1')).status, 404);
  assert.equal(await photos.fetch(secondary), undefined);
});

test('memory store restores discovery buckets when a legacy profile is saved', async () => {
  const { store, request } = fixture();
  const entry = { id: randomUUID(), revision: 1, profile: example, tokenHash: tokenHash(createToken()) };
  store.names.set('river stone', { entry });
  await store.update('river stone', entry, { ...entry, revision: 2 });
  assert.equal((await (await request('/api/search?q=stone+river')).json()).status, 'published');
});

test('hidden status takes precedence over duplicate reports in both stores', async () => {
  const store = new MemoryStore();
  for (const viewer of ['first', 'second', 'third']) await store.report('river', viewer);
  assert.equal(await store.report('river', 'first'), 'hidden');
});

test('saved answers can corroborate a partial name search', async () => {
  const { create, request } = fixture();
  const panel = { ...example.panel, title: 'River Stone', questions: [{ question: 'Where?', answer: 'Helsinki' }] };
  await create('River Stone', { profile: { ...example, panel } });
  assert.equal((await (await request('/api/search?q=river+helsinki')).json()).status, 'published');
});

test('corroborating details cannot substitute a different product number', async () => {
  const { create, request } = fixture();
  await create('River 42', { profile: { ...example, panel: { title: 'River 42', description: 'Replaced River 41' } } });
  assert.equal((await (await request('/api/search?q=river+41')).json()).status, 'missing');
});

test('full-width question punctuation still finds exact debate topics without a model', async () => {
  const { request } = fixture({ debateAI: { async generate() { return argument; }, async matches() { return false; } } });
  await stanceRequest(request).publish();
  assert.equal((await (await request('/api' + searchPath(topic + '？'))).json()).status, 'debate');
});

test('a negative color claim cannot imply that an arbitrary alternative is true', async () => {
  const { request } = fixture({ debateAI: { async generate() { return argument; }, async matches() { return 'opposite'; } } });
  await stanceRequest(request, 'no').publish({ topic: 'sky is green' });
  assert.equal((await (await request('/api/search?q=is+the+sky+red')).json()).status, 'missing');
});

const headlines = (page: number) => Array.from({ length: 6 }, (_, i) => ({ title: 'Story ' + page + '-' + i, snippet: 'Details' }));

test('a repeated first debate page is rejected and may be retried', async () => {
  let page = 1;
  const { request } = fixture({ debateAI: {
    async generate() { return { ...argument, stories: headlines(1) }; },
    async matches() { return false; }, async more() { return headlines(page++); },
  } });
  const debate = stanceRequest(request);
  await debate.publish();
  const next = () => request('/api/stances/' + debate.id + '?page=2', 'POST', {});
  assert.equal((await next()).status, 503);
  assert.equal((await next()).status, 200);
});

test('cached debate continuation remains readable when generation is offline', async () => {
  const store = new MemoryStore();
  const { request } = fixture({ store, debateAI: {
    async generate() { return { ...argument, stories: headlines(1) }; },
    async matches() { return false; }, async more() { return headlines(2); },
  } });
  const debate = stanceRequest(request);
  await debate.publish();
  const path = '/api/stances/' + debate.id + '?page=2';
  await request(path, 'POST', {});
  const offline = fixture({ store, debateAI: { async generate() { return argument; }, async matches() { return false; } } });
  assert.deepEqual(await (await offline.request(path, 'POST', {})).json(), { stories: headlines(2) });
});

test('sections hidden by the creator stay editable and are omitted from public search', async () => {
  const { create, request } = fixture();
  const hiddenSections = ['questions', 'socialLinks', 'relatedSearches', 'website'];
  const panel = { ...example.panel, hiddenSections, website: 'river.studio', socialLinks: ['github.com/river'],
    relatedSearches: ['River hours'], questions: [{ question: 'Where?', answer: 'Portland' }] };
  const { id, editLink } = await (await create('River Finch', { profile: { ...example, panel } })).json();
  for (const path of ['/api/search?q=river+finch', '/api/profile?q=river+finch']) {
    const { profile } = await (await request(path)).json();
    assert.deepEqual(profile.panel, { ...example.panel, hiddenSections });
  }
  const headers = { 'x-googule-edit-token': new URL(editLink).hash.slice(7) };
  const saved = await (await request('/api/edit/' + id, 'GET', undefined, undefined, headers)).json();
  assert.deepEqual(saved.profile.panel, panel);
});
