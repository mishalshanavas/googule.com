import { requestLimit } from '../../packages/shared/profile';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import { buildApi } from './api';
import { turnstile } from './auth';
import { DynamoStore } from './dynamo';
import { S3Photos } from './s3';

function config(key: string) {
  const value = process.env[key];
  if (!value) throw new Error('Missing Amplify configuration: ' + key);
  return value;
}

const defaultHost = 'googule-com.amplify.app';
const hosts = [defaultHost, 'googule.com', 'www.googule.com'];
const services = {
  store: new DynamoStore(config('PROFILE_TABLE')),
  photos: new S3Photos(config('SITE_BUCKET')),
  adminHash: process.env.ADMIN_TOKEN_HASH,
  ipSecret: config('IP_HASH_SECRET'),
  verify: turnstile(config('TURNSTILE_SECRET'), hosts),
};
const apis = new Map(hosts.map(host => [host, buildApi({ ...services, origin: 'https://' + host })]));

const admin = readFileSync(new URL('../apps/web/out/admin/index.html', import.meta.url));
const search = readFileSync(new URL('../apps/web/out/search/index.html', import.meta.url));
const create = readFileSync(new URL('../apps/web/out/create/index.html', import.meta.url));
const edit = readFileSync(new URL('../apps/web/out/edit/index.html', import.meta.url));
const previews = /facebookexternalhit|facebot|twitterbot|linkedinbot|slackbot|discordbot|whatsapp|telegrambot/i;

async function handle(req: IncomingMessage) {
  // Use only known production hosts when constructing private links and previews.
  const requestedHost = req.headers.host?.toLowerCase() ?? '';
  const host = apis.has(requestedHost) ? requestedHost : defaultHost;
  const url = new URL(req.url ?? '/', 'https://' + host);
  const method = req.method ?? 'GET';
  const read = method === 'GET' || method === 'HEAD';
  const headers = new Headers(req.headers as Record<string, string>);
  if (url.pathname === '/api/preview') return new Response(null, { status: 404 });
  if (read && /^\/search\/?$/.test(url.pathname) && previews.test(headers.get('user-agent') ?? '')) {
    url.pathname = '/api/preview';
  }
  if (!url.pathname.startsWith('/api/')) {
    if (!read) return new Response(null, { status: 405 });
    const page = /^\/search\/?$/.test(url.pathname) ? search
      : /^\/admin\/?$/.test(url.pathname) ? admin
      : /^\/create\/?$/.test(url.pathname) ? create
      : /^\/edit(?:\/[0-9a-f-]{36})?\/?$/i.test(url.pathname) ? edit : undefined;
    if (!page) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(page), {
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' },
    });
  }

  if (!read && method !== 'POST' && method !== 'PUT') return new Response(null, { status: 405 });
  const init: RequestInit & { duplex?: 'half' } = { method, headers };
  if (!read) {
    const hash = headers.get('x-googule-content-sha256');
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > requestLimit(url.pathname)) return new Response(null, { status: 413 });
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks);
    if (hash !== createHash('sha256').update(body).digest('hex')) {
      return Response.json({ error: 'Invalid request body hash.' }, { status: 400 });
    }
    init.body = new Uint8Array(body);
  }
  // CloudFront appends the viewer address after any values supplied by the client.
  const viewer = headers.get('x-forwarded-for')?.split(',').at(-1)?.trim();
  return apis.get(host)!(new Request(url, init), viewer);
}

createServer(async (req, res) => {
  try {
    const response = await handle(req);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(req.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(500, { 'cache-control': 'no-store' });
    res.end();
  }
}).listen(Number(process.env.PORT ?? 3000), process.env.HOST ?? '127.0.0.1');
