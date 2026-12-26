import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import next from 'next';
import { buildApi } from './api';
import { MemoryPhotos } from './photos';
import { MemoryStore } from './store';
import { ApiError } from './validation';

const port = Number(process.env.PORT ?? 3000);
const host = 'localhost';
const web = next({ dev: true, dir: fileURLToPath(new URL('../web', import.meta.url)), hostname: host, port });
const photos = new MemoryPhotos();
const api = buildApi({
  store: new MemoryStore(),
  photos,
  localUploads: photos,
  origin: 'http://' + host + ':' + port,
  ipSecret: randomBytes(32).toString('hex'),
  verify: async (token) => {
    if (token !== 'local-development') throw new ApiError(403, 'Development verification failed.');
  },
});

await web.prepare();
const nextHandler = web.getRequestHandler();

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://' + host + ':' + port);
  try {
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
      await web.render(req, res, '/edit', {});
      return;
    }
    await nextHandler(req, res);
  } catch {
    res.writeHead(500);
    res.end('Development server error');
  }
}).listen(port, host, () => console.log('Googule is ready at http://' + host + ':' + port));
