import { ADMIN_HEADER } from '../../packages/shared/admin';
import { ID_PATTERN } from '../../packages/shared/profile';
import { timingSafeEqual } from 'node:crypto';
import { createToken, tokenHash } from './auth';
import { photoKeys, profileSummary, type Store } from './store';
import { ApiError } from './validation';
import type { Photos } from './photos';

export function requireAdmin(req: Request, digest?: string) {
  if (!digest || !/^[0-9a-f]{64}$/.test(digest)) throw new ApiError(503, 'Administrator access is not configured.');
  const password = req.headers.get(ADMIN_HEADER);
  if (!password || !timingSafeEqual(Buffer.from(tokenHash(password), 'hex'), Buffer.from(digest, 'hex'))) {
    throw new ApiError(403, 'Invalid administrator password.');
  }
}

export async function adminAction(store: Store, body: Record<string, unknown>, now: number, origin: string, photos: Photos) {
  const { action, id, cursor } = body;
  if (action === 'profiles') {
    if (cursor !== undefined && (typeof cursor !== 'string' || !cursor || Buffer.byteLength(cursor) > 2048)) {
      throw new ApiError(400, 'Invalid page cursor.');
    }
    return store.adminProfiles(cursor);
  }
  if (action === 'debates') {
    const entries = await store.debateEntries(now);
    return { debates: entries.map(({ id, topic, expiresAt }) => ({ id, topic, expiresAt })) };
  }
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw new ApiError(400, 'Invalid record ID.');
  if (action === 'end') {
    const row = await store.debate(id);
    if (!row?.argument || row.ended || !row.expiresAt || row.expiresAt <= now ||
        !(await store.debateEntries(now)).some(entry => entry.id === id)) {
      throw new ApiError(409, 'This debate is no longer active. Refresh the list.');
    }
    await store.endDebate(id, row.tokenHash);
    return { ended: true };
  }
  if (action !== 'delete' && action !== 'share' && action !== 'revoke' && action !== 'inspect' &&
      action !== 'hide' && action !== 'restore' && action !== 'clear') throw new ApiError(400, 'Unknown action.');
  const name = await store.nameForId(id);
  const row = name && await store.lookup(name);
  if (!name || !row || row.entry?.id !== id) throw new ApiError(404, 'Profile not found.');
  const before = profileSummary(name, row);
  if (action === 'delete') {
    if (before.revision !== body.revision || !await store.deleteProfile(name, row.entry)) {
      throw new ApiError(409, 'Profile changed. Refresh the list.');
    }
    const results = await Promise.allSettled(photoKeys(row.entry.photo).map(key => photos.remove(key)));
    return { deleted: true, photoCleanupFailed: results.some(result => result.status === 'rejected') };
  }
  if (action === 'share' || action === 'revoke') {
    if (before.hidden || before.blocked || before.revision !== body.revision) {
      throw new ApiError(409, 'Profile changed or unavailable. Refresh the list.');
    }
    const next = { ...row.entry, revision: before.revision + 1 };
    let editLink: string | undefined;
    if (action === 'share') {
      const token = createToken();
      next.sharedHash = tokenHash(token);
      next.sharedUntil = now + 7 * 86_400_000;
      editLink = origin + '/edit/' + id + '#token=' + token;
    } else {
      delete next.sharedHash;
      delete next.sharedUntil;
    }
    if (!await store.update(name, row.entry, next)) throw new ApiError(409, 'Profile changed. Refresh the list.');
    return { profile: profileSummary(name, { ...row, entry: next }), editLink };
  }
  if (action === 'inspect') {
    if (before.revision !== body.revision) throw new ApiError(409, 'Profile changed. Refresh the list.');
    return { profile: row.entry.profile, hasPhotos: row.entry.photo?.state === 'approved' };
  }
  if (before.revision !== body.revision || before.epoch !== body.epoch || before.reports !== body.reports ||
      before.hidden !== (action === 'restore') || (action === 'clear' && !before.reports) ||
      (action === 'restore' && before.blocked) || !await store.reviewProfile(name, before, action)) {
    throw new ApiError(409, 'This profile has changed or cannot be updated. Refresh the list.');
  }
  return { ...before, hidden: action === 'hide',
    ...(action !== 'hide' && { reports: 0, epoch: before.epoch + 1 }) };
}
