import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { S3Client } from '@aws-sdk/client-s3';
import { firstName, normalizeName, searchPath } from '../packages/shared/profile';
import { demoProfiles } from '../packages/shared/demo-profiles';
import { BLOCKLIST_VERSION, blockedName, blockedText } from '../packages/shared/moderation';
import { buildApi } from '../apps/api/api';
import { createToken, tokenHash, turnstile, verifyToken } from '../apps/api/auth';
import { MemoryPhotos } from '../apps/api/photos';
import { S3Photos } from '../apps/api/s3';
import { MemoryStore } from '../apps/api/store';
import { searchWeb } from '../apps/api/web-search';
import { ApiError, nameInput } from '../apps/api/validation';

const origin = 'https://googule.com';
const example = {
  results: [{ title: 'Town notebook', displayUrl: 'digest.example/news', snippet: 'Details < & "notes".', date: '2024-02-29' }],
  panel: { title: 'A Sample', description: 'Local fictional profile.' },
};

function fixture(webSearch?: Parameters<typeof buildApi>[0]['webSearch']) {
  const store = new MemoryStore();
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
    store, photos, localUploads: photos, origin, ipSecret: 'test-secret', verify: challenge, webSearch,
  });
  function request(path: string, method = 'GET', body?: object, ip = '192.0.2.1', headers: Record<string, string> = {}) {
    return handle(new Request(origin + path, {
      method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body),
    }), ip);
  }
  function create(name = 'a sample', extra: object = {}) {
    return request('/api/profile', 'POST', { name, profile: example, challenge: 'create', ...extra });
  }
  return { request, create, handle, store };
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

test('only a confirmed profile miss reaches the web search provider', async () => {
  const calls: string[] = [];
  const { request, create } = fixture(async (query, view) => {
    calls.push(query);
    return { status: 'web', view, results: [], images: [] };
  });
  await create();
  assert.equal((await (await request('/api/search?q=a+sample')).json()).status, 'published');
  assert.equal((await (await request('/api/search?q=taylor+swift')).json()).status, 'unavailable');
  const web = await request('/api/search?q=HAI&q=other&view=books&oq=ignored');
  assert.equal((await web.json()).view, 'books');
  assert.equal(web.headers.get('cache-control'), 'no-store');
  assert.deepEqual(calls, ['hai']);
});

test('Tavily uses keyless search by default, filters unsafe links and falls back at the limit', async (t) => {
  const original = process.env.TAVILY_API_KEY;
  delete process.env.TAVILY_API_KEY;
  t.after(() => {
    if (original === undefined) delete process.env.TAVILY_API_KEY;
    else process.env.TAVILY_API_KEY = original;
  });
  const store = new MemoryStore();
  const limits: number[] = [];
  store.rate = async (_, __, limit) => { limits.push(limit); return true; };
  const providers: string[] = [];
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    providers.push(url.hostname);
    const token = new Headers(init?.headers).get('Authorization');
    if (url.hostname === 'api.tavily.com') {
      assert.equal(token, process.env.TAVILY_API_KEY ? 'Bearer test-key' : null);
      assert.equal(new Headers(init?.headers).get('X-Tavily-Access-Mode'), token ? null : 'keyless');
      assert.equal(init?.method, 'POST');
      const body = JSON.parse(String(init?.body));
      assert.equal(body.query, 'hai & tea');
      assert.equal(body.search_depth, 'basic');
      assert.equal(body.auto_parameters, false);
      return Response.json({ results: [
        { title: 'Tea', url: 'https://example.org/tea', content: 'A guide to tea.', favicon: 'https://example.org/icon.png' },
        { title: 'https://example.org/other', url: 'https://example.org/other' },
        { title: 'Unsafe', url: 'javascript:alert(1)' },
      ] });
    }
    assert.equal(token, null);
    if (url.hostname === 'openlibrary.org') return Response.json({ docs: [] });
    return Response.json({ pages: [{ key: 'Tea', title: 'Tea' }, { key: 'tea', title: 'tea' }] });
  };
  const result = await searchWeb('hai & tea', 'all', store, request);
  await searchWeb('hai & tea', 'all', store, request);
  assert.deepEqual(limits, [30]);
  assert.deepEqual(result.results.map(item => item.url), ['https://example.org/tea']);
  assert.equal(result.results[0].favicon, 'https://example.org/icon.png');
  process.env.TAVILY_API_KEY = 'test-key';
  await searchWeb('hai & tea', 'all', store, request);
  assert.deepEqual(limits, [30, 1000]);
  store.rate = async () => false;
  const fallback = await searchWeb('another query', 'all', store, request);
  assert.equal(providers.filter(host => host === 'api.tavily.com').length, 2);
  assert.equal(providers.filter(host => host === 'en.wikipedia.org').length, 4);
  assert.equal(fallback.results.length, 1);
});

test('the Maple Quill demo can be published and found by name', async () => {
  const { create, request } = fixture();
  const profile = demoProfiles['Maple Quill'];
  assert.equal((await create('Maple Quill', { profile })).status, 201);
  const result = await request('/api/profile?q=MAPLE+QUILL');
  assert.deepEqual(await result.json(), { status: 'published', hasPhoto: false, profile });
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

test('Turnstile rejects expired, invalid and wrong-action challenges', async () => {
  const { request, create } = fixture();
  for (const challenge of ['expired', 'invalid', 'report']) {
    assert.equal((await create('a sample', { challenge })).status, 403);
  }
  assert.equal((await request('/api/report', 'POST', { name: 'a sample' })).status, 400);
  assert.equal((await create()).status, 201);
});

test('rate limits are atomic, are scoped to verified IP and return a retry time', async () => {
  const { request } = fixture();
  const requests = Array.from({ length: 5 }, (_, index) =>
    request('/api/profile', 'POST', { name: 'name ' + index, profile: example, challenge: 'create' }, '192.0.2.10', {
      'x-googule-viewer-ip': '198.51.100.' + index, 'x-forwarded-for': '198.51.100.' + index,
    }));
  const responses = await Promise.all(requests);
  assert.equal(responses.filter(({ status }) => status === 201).length, 3);
  for (const response of responses.filter(({ status }) => status !== 201)) {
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
    if (name !== 'a sample') assert.match(beforeHtml, /Open this search to see web results on Googule/);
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

test('photos require a single size-bound WebP upload and remain private until approved', async () => {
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
  const created = await create('a sample', { uploadId: upload.id });
  assert.equal(created.status, 201);
  assert.equal((await request('/api/photo?q=a+sample')).status, 404);
  assert.equal((await (await request('/api/profile?q=a+sample')).json()).hasPhoto, false);
  const row = store.names.get('a sample')!;
  row.entry!.photo!.state = 'approved';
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
