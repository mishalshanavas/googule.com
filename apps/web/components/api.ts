import { ADMIN_HEADER } from '../../../packages/shared/admin';

export async function write<T>(path: string, body: object, method = 'POST', token?: string | { adminKey: string }): Promise<T> {
  const data = JSON.stringify(body);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data));
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const response = await fetch(path, {
    signal: AbortSignal.timeout(30_000), method, body: data, cache: 'no-store', referrerPolicy: 'no-referrer',
    headers: {
      'content-type': 'application/json', 'x-googule-content-sha256': hash,
      ...(typeof token === 'object' ? { [ADMIN_HEADER]: token.adminKey } : token ? { 'x-googule-edit-token': token } : {}),
    },
  });
  return responseData<T>(response);
}

export async function responseData<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const seconds = Number(response.headers.get('retry-after'));
    throw new Error((data?.error ?? 'The service is temporarily unavailable. Try again.') +
      (seconds > 0 && response.status === 429 ? ' Retry in ' + Math.ceil(seconds / 60) + ' minute(s).' : ''));
  }
  return data as T;
}

export async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    return 'Link copied.';
  } catch {
    return 'Copy this link manually.';
  }
}
