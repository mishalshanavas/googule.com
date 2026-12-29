import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import ipaddr from 'ipaddr.js';
import { isIP } from 'node:net';
import { ApiError } from './validation';

export const EDIT_HEADER = 'x-googule-edit-token';

export function createToken() {
  return randomBytes(32).toString('base64url');
}

export function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export function verifyToken(token: string | null, digest: string) {
  if (!/^[0-9a-f]{64}$/i.test(digest)) return false;
  const match = timingSafeEqual(Buffer.from(tokenHash(token ?? ''), 'hex'), Buffer.from(digest, 'hex'));
  return match && token !== null && /^[A-Za-z0-9_-]{43}$/.test(token);
}

export function viewerKey(ip: string | undefined, secret: string) {
  if (!ip || !isIP(ip) || ip.includes('%')) throw new ApiError(403, 'The viewer address could not be verified.');
  // URL canonicalizes alternate IPv6 spellings. The local adapter supplies the socket address.
  const address = ipaddr.process(ip);
  const canonical = address.kind() === 'ipv4' ? address.toString() : new URL('http://[' + ip + ']').hostname;
  return createHmac('sha256', secret).update(canonical).digest('hex');
}

export type Action = 'create' | 'report' | 'upload' | 'stance' | 'draft';
export type VerifyChallenge = (token: string, ip: string, action: Action) => Promise<void>;

export function turnstile(secret: string, hosts: string[], fetcher = fetch): VerifyChallenge {
  return async (token, ip, action) => {
    let response: { success?: boolean; hostname?: string; action?: string; 'error-codes'?: string[] };
    try {
      const check = await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: new URLSearchParams({ secret, response: token, remoteip: ip }),
        signal: AbortSignal.timeout(1800),
      });
      if (!check.ok) throw new Error('Siteverify unavailable');
      response = await check.json();
      if (typeof response?.success !== 'boolean' ||
          (response['error-codes'] !== undefined && !Array.isArray(response['error-codes']))) throw new Error('Malformed Siteverify response');
    } catch {
      throw new ApiError(503, 'Verification is temporarily unavailable. Try again.', 5);
    }
    if (response['error-codes']?.some((code) => ['internal-error', 'invalid-input-secret', 'missing-input-secret'].includes(code))) {
      throw new ApiError(503, 'Verification is temporarily unavailable. Try again.', 5);
    }
    if (!response.success || response.action !== action || !hosts.includes(response.hostname ?? '')) {
      throw new ApiError(403, 'Verification expired or failed. Complete a new challenge and retry.');
    }
  };
}
