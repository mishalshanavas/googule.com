import sharp from 'sharp';
import { resultDestination, type Profile } from '../../packages/shared/profile';

// Only the public host is shared with the icon service, never a result path or query.
async function fetchIcon(host: string, signal: AbortSignal, request: typeof fetch) {
  const endpoint = new URL('https://t2.gstatic.com/faviconV2');
  endpoint.search = new URLSearchParams({
    client: 'SOCIAL', type: 'FAVICON', fallback_opts: 'TYPE,SIZE,URL', url: 'https://' + host, size: '32',
  }).toString();
  const response = await request(endpoint, { signal, redirect: 'error' });
  if (!response.ok || !response.body || !/^image\/(png|jpeg|webp)(;|$)/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel();
    return;
  }
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > 65536) return;
    chunks.push(chunk);
  }
  const image = sharp(Buffer.concat(chunks), { limitInputPixels: 256 * 256 });
  const { format } = await image.metadata();
  if (!format || !['png', 'jpeg', 'webp'].includes(format)) return;
  const icon = await image.resize(32, 32, { fit: 'contain', background: 'transparent' }).webp().toBuffer();
  if (icon.length <= 3072) return 'data:image/webp;base64,' + icon.toString('base64');
}

export async function resultIcons(profile: Profile, previous: Record<string, string> = {}, request = fetch) {
  const hosts = new Set<string>();
  for (const result of profile.results) {
    const destination = resultDestination(result.displayUrl);
    if (destination) hosts.add(destination.hostname);
  }
  const icons: Record<string, string> = {};
  const pending: string[] = [];
  for (const host of hosts) {
    if (previous[host]) icons[host] = previous[host];
    else pending.push(host);
  }
  // Keep publication bounded even for a full profile or an unavailable provider.
  const signal = AbortSignal.timeout(3000);
  async function worker() {
    while (!signal.aborted && pending.length) {
      const host = pending.shift()!;
      const icon = await fetchIcon(host, signal, request).catch(() => undefined);
      if (icon) icons[host] = icon;
    }
  }
  await Promise.all(Array.from({ length: Math.min(5, pending.length) }, worker));
  return icons;
}
