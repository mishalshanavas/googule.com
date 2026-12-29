import type { AdminPage, AdminProfile, ReviewAction } from '../../packages/shared/admin';
import { blockedName } from '../../packages/shared/moderation';
import { discoverProfile, profileKeys } from './profile-match';
import { normalizeName, phraseKey, type Profile } from '../../packages/shared/profile';
import type { Argument, Side } from '../../packages/shared/debate';

export interface Photo {
  extraKeys?: string[];
  key: string;
  state: 'pending' | 'approved';
}

export function photoKeys(photo?: Photo) {
  return photo ? [photo.key, ...(photo.extraKeys ?? [])] : [];
}

export interface SavedProfile {
  sharedHash?: string;
  sharedUntil?: number;
  icons?: Record<string, string>;
  id: string;
  tokenHash: string;
  revision: number;
  profile: Profile;
  aliases?: string[];
  searchName?: string;
  matchName?: true;
  photo?: Photo;
}

export interface NameRecord {
  entry?: SavedProfile;
  phraseOwner?: string;
  hidden?: boolean;
  reports?: number;
  reportEpoch?: number;
}

export interface DebateDraft {
  tokenHash: string;
  topic: string;
  side: Side;
  lease: string;
  leaseUntil: number;
  expires: number;
}

export interface DebateRecord extends DebateDraft {
  argument?: Argument;
  expiresAt?: number;
  ended?: true;
}

export interface DebateEntry {
  id: string;
  key: string;
  topic: string;
  expiresAt: number;
}

export function profileSummary(name: string, row: NameRecord): AdminProfile {
  const entry = row.entry!;
  return {
    sharedUntil: entry.sharedUntil,
    id: entry.id, name: entry.searchName ?? name, aliases: entry.aliases ?? [], revision: entry.revision,
    reports: row.reports ?? 0, epoch: row.reportEpoch ?? 0, hidden: !!row.hidden, blocked: blockedName(name) || blockedName(phraseKey(name)),
  };
}

export interface Store {
  adminProfiles(cursor?: string): Promise<AdminPage>;
  reviewProfile(name: string, expected: AdminProfile, action: ReviewAction): Promise<boolean>;
  profileCandidates(keys: string[]): Promise<Set<string>>;
  debateEntries(now: number): Promise<DebateEntry[]>;
  debate(id: string): Promise<DebateRecord | undefined>;
  reserveDebate(id: string, draft: DebateDraft, now: number): Promise<boolean>;
  releaseDebate(id: string, lease: string): Promise<void>;
  publishDebate(id: string, lease: string, argument: Argument, expiresAt: number, entry?: DebateEntry): Promise<boolean>;
  endDebate(id: string, tokenHash: string): Promise<void>;
  lookup(name: string): Promise<NameRecord | undefined>;
  nameForId(id: string): Promise<string | undefined>;
  create(name: string, entry: SavedProfile): Promise<boolean>;
  deleteProfile(name: string, entry: SavedProfile): Promise<boolean>;
  update(name: string, previous: SavedProfile, next: SavedProfile): Promise<boolean>;
  rate(key: string, expires: number, limit: number): Promise<boolean>;
  report(name: string, reporter: string): Promise<'recorded' | 'duplicate' | 'hidden' | 'retry'>;
}

export function phraseKeys(name: string, entry: SavedProfile) {
  const keys = new Set(entry.aliases?.map(phraseKey));
  // Older records never reserved a keyword key. An ordinary edit must not require one.
  if (entry.matchName) keys.add(phraseKey(name));
  if (entry.searchName) {
    keys.add(normalizeName(entry.searchName));
    keys.add(phraseKey(entry.searchName));
  }
  keys.delete(name);
  return keys;
}

export async function resolveSearch(store: Store, query: string, discover = true) {
  const exact = await store.lookup(query);
  if (exact?.entry || exact?.hidden) return { name: query, row: exact };
  if (exact?.phraseOwner) {
    const owner = await store.lookup(exact.phraseOwner);
    if (owner?.entry && phraseKeys(exact.phraseOwner, owner.entry).has(query)) {
      return { name: exact.phraseOwner, row: owner };
    }
  }
  const quoted = /^"([^"]+)"$/u.exec(query);
  if (quoted) {
    const phrase = quoted[1].trim();
    if (phrase && !phrase.startsWith('#')) return resolveSearch(store, phrase, discover);
  }
  const key = phraseKey(query);
  if (!key) return { name: query, row: exact };
  const normalized = key === query ? exact : await store.lookup(key);
  if (normalized?.entry || normalized?.hidden) return { name: key, row: normalized };
  const name = normalized?.phraseOwner;
  if (name && key !== query) {
    const row = await store.lookup(name);
    if (row?.entry && phraseKeys(name, row.entry).has(key)) return { name, row };
  }
  const found = discover && await discoverProfile(store, query);
  return found || { name: query, row: exact };
}

export class MemoryStore implements Store {
  constructor(private readonly now: () => number = Date.now) {}

  private readonly entries = new Map<string, DebateEntry>();
  async debateEntries(now: number) {
    return [...this.entries.values()].filter(entry => entry.expiresAt > now);
  }
  private readonly debates = new Map<string, DebateRecord>();
  readonly names = new Map<string, NameRecord>();
  private readonly buckets = new Map<string, Set<string>>();
  async profileCandidates(keys: string[]) {
    return new Set(keys.flatMap(key => [...(this.buckets.get(key) ?? [])]));
  }
  private readonly ids = new Map<string, string>();
  private readonly reporters = new Set<string>();
  private readonly rates = new Map<string, { count: number; expires: number }>();

  async adminProfiles(cursor?: string) {
    const rows = [...this.names].filter(([, row]) => row.entry);
    const start = cursor ? rows.findIndex(([name]) => name === cursor) + 1 : 0;
    const page = rows.slice(start, start + 100);
    return { profiles: page.map(([name, row]) => profileSummary(name, row)),
      cursor: start + page.length < rows.length ? page.at(-1)?.[0] : undefined };
  }

  async reviewProfile(name: string, expected: AdminProfile, action: ReviewAction) {
    const row = this.names.get(name);
    if (!row?.entry || row.entry.id !== expected.id || row.entry.revision !== expected.revision ||
        !!row.hidden !== expected.hidden || (row.reports ?? 0) !== expected.reports ||
        (row.reportEpoch ?? 0) !== expected.epoch) return false;
    this.names.set(name, { ...row, hidden: action === 'hide',
      ...(action !== 'hide' && { reports: 0, reportEpoch: expected.epoch + 1 }) });
    return true;
  }

  async lookup(name: string) { return this.names.get(name); }
  async nameForId(id: string) { return this.ids.get(id); }

  async debate(id: string) { return this.debates.get(id); }

  async reserveDebate(id: string, draft: DebateDraft, now: number) {
    const previous = this.debates.get(id);
    if (previous && (previous.argument || previous.leaseUntil > now || previous.tokenHash !== draft.tokenHash ||
        previous.topic !== draft.topic || previous.side !== draft.side)) return false;
    this.debates.set(id, draft);
    return true;
  }

  async releaseDebate(id: string, lease: string) {
    const row = this.debates.get(id);
    if (row?.lease === lease && !row.argument) this.debates.set(id, { ...row, leaseUntil: 0 });
  }

  async publishDebate(id: string, lease: string, argument: Argument, expiresAt: number, entry?: DebateEntry) {
    const row = this.debates.get(id);
    if (row?.lease !== lease || row.argument) return false;
    if (entry) this.entries.set(entry.key, entry);
    this.debates.set(id, { ...row, argument, expiresAt, expires: Math.ceil(expiresAt / 1000) });
    return true;
  }

  async endDebate(id: string, tokenHash: string) {
    const row = this.debates.get(id);
    if (row?.tokenHash === tokenHash && row.argument) {
      this.debates.set(id, { ...row, ended: true });
      for (const [key, entry] of this.entries) if (entry.id === id) this.entries.delete(key);
    }
  }

  private indexPhrases(name: string, next: SavedProfile, previous?: SavedProfile) {
    const keys = phraseKeys(name, next);
    const before = previous ? phraseKeys(name, previous) : new Set<string>();
    for (const key of keys) {
      if (before.has(key)) continue;
      const row = this.names.get(key);
      if (row?.phraseOwner || row?.entry || row?.hidden) return false;
    }
    for (const key of before) {
      if (keys.has(key)) continue;
      const row = { ...this.names.get(key) };
      delete row.phraseOwner;
      this.names.set(key, row);
    }
    for (const key of keys) {
      this.names.set(key, { ...this.names.get(key), phraseOwner: name });
    }
    return true;
  }

  async create(name: string, entry: SavedProfile) {
    const existing = this.names.get(name);
    if (existing?.entry || existing?.hidden || existing?.phraseOwner || this.ids.has(entry.id)) return false;
    if (!this.indexPhrases(name, entry)) return false;
    this.names.set(name, { ...existing, entry });
    this.ids.set(entry.id, name);
    this.indexName(name);
    return true;
  }

  private indexName(name: string) {
    for (const key of profileKeys(name)) {
      const bucket = this.buckets.get(key) ?? new Set<string>();
      bucket.add(name);
      this.buckets.set(key, bucket);
    }
  }

  async deleteProfile(name: string, entry: SavedProfile) {
    const row = this.names.get(name);
    if (row?.entry?.id !== entry.id || row.entry.revision !== entry.revision) return false;
    this.names.set(name, { reportEpoch: (row.reportEpoch ?? 0) + 1 });
    this.ids.delete(entry.id);
    for (const key of phraseKeys(name, entry)) {
      const alias = this.names.get(key);
      if (alias?.phraseOwner === name) delete alias.phraseOwner;
    }
    for (const key of profileKeys(name)) this.buckets.get(key)?.delete(name);
    return true;
  }

  async update(name: string, previous: SavedProfile, next: SavedProfile) {
    const row = this.names.get(name);
    if (!row || row.hidden || row.entry?.id !== previous.id || row.entry.revision !== previous.revision) return false;
    if (!this.indexPhrases(name, next, previous)) return false;
    this.names.set(name, { ...row, entry: next });
    this.indexName(name);
    return true;
  }

  async rate(key: string, expires: number, limit: number) {
    const now = this.now() / 1000;
    for (const [id, rate] of this.rates) if (rate.expires <= now) this.rates.delete(id);
    const count = this.rates.get(key)?.count ?? 0;
    if (count >= limit) return false;
    this.rates.set(key, { count: count + 1, expires });
    return true;
  }

  async report(name: string, reporter: string) {
    const row = this.names.get(name);
    const key = JSON.stringify([name, row?.reportEpoch ?? 0, reporter]);
    if (row?.hidden) return 'hidden';
    if (this.reporters.has(key)) return 'duplicate';
    const reports = (row?.reports ?? 0) + 1;
    this.reporters.add(key);
    this.names.set(name, { ...row, reports, hidden: reports >= 3 });
    return 'recorded';
  }
}
