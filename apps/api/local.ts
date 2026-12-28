import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import next from 'next';
import { demoProfiles, sampleName } from '../../packages/shared/demo-profiles';
import { buildApi } from './api';
import { createToken, tokenHash } from './auth';
import { inlinePhoto, MemoryPhotos } from './photos';
import { MemoryStore } from './store';
import { ApiError, profileInput, writeName } from './validation';

const port = Number(process.env.PORT ?? 3000);
const host = 'localhost';
const web = next({ dev: true, dir: fileURLToPath(new URL('../web', import.meta.url)), hostname: host, port });
const photos = new MemoryPhotos();
const store = new MemoryStore();
const [portraitKey, ...extraKeys] = await Promise.all(['quill', 'fair', 'binding', 'library'].map(async photo => {
  const file = await readFile(new URL('../web/assets/maple-' + photo + '.webp', import.meta.url));
  return photos.save(await inlinePhoto(file.toString('base64')));
}));
for (const [name, profile] of Object.entries(demoProfiles)) {
  await store.create(writeName(name), {
    id: randomUUID(),
    tokenHash: tokenHash(createToken()),
    revision: 1,
    searchName: name,
    matchName: true,
    profile: profileInput(profile),
    ...(name === sampleName && {
      aliases: ['maple qill'],
      photo: { state: 'approved' as const, key: portraitKey, extraKeys },
    }),
  });
}
const api = buildApi({
  store,
  photos,
  localUploads: photos,
  origin: 'http://' + host + ':' + port,
  adminHash: process.env.ADMIN_TOKEN_HASH,
  ipSecret: randomBytes(32).toString('hex'),
  verify: async (token) => {
    if (token !== 'local-development') throw new ApiError(403, 'Development verification failed.');
  },
});

await web.prepare();
const nextHandler = web.getRequestHandler();

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://' + host + ':' + port);
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (url.pathname.startsWith('/api/')) {
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      const init: RequestInit & { duplex?: 'half' } = {
        method: req.method, headers: req.headers as Record<string, string>,
        ...(hasBody ? { body: Readable.toWeb(req) as ReadableStream, duplex: 'half' } : {}),
      };
      // Never trust forwarded address headers on the development server.
      const response = await api(new Request(url, init), req.socket.remoteAddress);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(req.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
      return;
    }
    if (/^\/edit\/[0-9a-f-]+\/?$/i.test(url.pathname)) {
      req.url = '/edit';
    }
    await nextHandler(req, res);
  } catch {
    res.writeHead(500);
    res.end('Development server error');
  }
}).listen(port, host, () => console.log('Googule is ready at http://' + host + ':' + port));
