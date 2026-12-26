import type { Profile } from '../../packages/shared/profile';

export interface Photo {
  key: string;
  state: 'pending' | 'approved';
}

export interface SavedProfile {
  id: string;
  tokenHash: string;
  revision: number;
  profile: Profile;
  photo?: Photo;
}

export interface NameRecord {
  entry?: SavedProfile;
  hidden?: boolean;
  reports?: number;
  reportEpoch?: number;
}

export interface Store {
  lookup(name: string): Promise<NameRecord | undefined>;
  nameForId(id: string): Promise<string | undefined>;
  create(name: string, entry: SavedProfile): Promise<boolean>;
  update(name: string, previous: SavedProfile, next: SavedProfile): Promise<boolean>;
  rate(key: string, expires: number, limit: number): Promise<boolean>;
  report(name: string, reporter: string): Promise<'recorded' | 'duplicate' | 'hidden' | 'retry'>;
}

export class MemoryStore implements Store {
  readonly names = new Map<string, NameRecord>();
  private readonly ids = new Map<string, string>();
  private readonly reporters = new Set<string>();
  private readonly rates = new Map<string, { count: number; expires: number }>();

  async lookup(name: string) { return this.names.get(name); }
  async nameForId(id: string) { return this.ids.get(id); }

  async create(name: string, entry: SavedProfile) {
    const existing = this.names.get(name);
    if (existing?.entry || existing?.hidden || this.ids.has(entry.id)) return false;
    this.names.set(name, { ...existing, entry });
    this.ids.set(entry.id, name);
    return true;
  }

  async update(name: string, previous: SavedProfile, next: SavedProfile) {
    const row = this.names.get(name);
    if (!row || row.hidden || row.entry?.revision !== previous.revision) return false;
    this.names.set(name, { ...row, entry: next });
    return true;
  }

  async rate(key: string, expires: number, limit: number) {
    const now = Date.now() / 1000;
    for (const [id, rate] of this.rates) if (rate.expires <= now) this.rates.delete(id);
    const count = this.rates.get(key)?.count ?? 0;
    if (count >= limit) return false;
    this.rates.set(key, { count: count + 1, expires });
    return true;
  }

  async report(name: string, reporter: string) {
    const row = this.names.get(name);
    const key = JSON.stringify([name, row?.reportEpoch ?? 0, reporter]);
    if (this.reporters.has(key)) return 'duplicate';
    if (row?.hidden) return 'hidden';
    const reports = (row?.reports ?? 0) + 1;
    this.reporters.add(key);
    this.names.set(name, { ...row, reports, hidden: reports >= 3 });
    return 'recorded';
  }
}
