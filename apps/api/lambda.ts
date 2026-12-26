import { buildApi } from './api';
import { VIEWER_HEADER, turnstile } from './auth';
import { DynamoStore } from './dynamo';
import { S3Photos } from './s3';

interface FunctionUrlEvent {
  rawPath: string;
  rawQueryString: string;
  headers: Record<string, string>;
  requestContext: { http: { method: string } };
  body?: string;
  isBase64Encoded?: boolean;
}

function config(key: string) {
  const value = process.env[key];
  if (!value) throw new Error('Missing Lambda configuration: ' + key);
  return value;
}

const origin = config('PUBLIC_ORIGIN');
const api = buildApi({
  store: new DynamoStore(config('PROFILE_TABLE')),
  photos: new S3Photos(config('SITE_BUCKET')),
  origin,
  ipSecret: config('IP_HASH_SECRET'),
  verify: turnstile(config('TURNSTILE_SECRET'), [new URL(origin).hostname, 'www.' + new URL(origin).hostname]),
});

export async function handler(event: FunctionUrlEvent) {
  const headers = new Headers(event.headers);
  const method = event.requestContext.http.method;
  const request = new Request(origin + event.rawPath + (event.rawQueryString ? '?' + event.rawQueryString : ''), {
    method,
    headers,
    body: event.body !== undefined && method !== 'GET' && method !== 'HEAD'
      ? event.isBase64Encoded ? new Uint8Array(Buffer.from(event.body, 'base64')) : event.body
      : undefined,
  });
  // Only CloudFront has invoke permissions. Its viewer function overwrites this header.
  const response = await api(request, headers.get(VIEWER_HEADER) ?? undefined);
  const binary = response.headers.get('content-type') === 'image/webp';
  const body = await response.arrayBuffer();
  return {
    statusCode: response.status,
    headers: Object.fromEntries(response.headers),
    isBase64Encoded: binary,
    body: method === 'HEAD' ? '' : Buffer.from(body).toString(binary ? 'base64' : 'utf8'),
  };
}
