export const MAX_RESULTS = 30;
export const PAGE_SIZE = 10;
export const MAX_PROFILE_BYTES = 12 * 1024;
export const MAX_UPLOAD_BYTES = 200_000;
export const MAX_NAME_LENGTH = 80;
export const ID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export interface Result {
  title: string;
  displayUrl: string;
  snippet: string;
  date?: string;
  url?: string;
}

export interface PanelFact {
  label: string;
  value: string;
}

export interface Panel {
  title: string;
  subtitle?: string;
  description: string;
  source?: string;
  facts?: PanelFact[];
}

export interface Profile {
  results: Result[];
  panel?: Panel;
}

export type Lookup =
  | { status: 'published'; profile: Profile; hasPhoto: boolean }
  | { status: 'missing' | 'unavailable' };

export interface EditProfile {
  id: string;
  name: string;
  revision: number;
  profile: Profile;
  photo?: 'pending' | 'approved';
}

export function normalizeName(name: string) {
  return name.toLowerCase().trim().replace(/\s+/gu, ' ');
}

export function firstName(params: URLSearchParams) {
  return normalizeName(params.get('q') ?? '');
}

export function searchPath(name: string) {
  return '/search?' + new URLSearchParams({ q: normalizeName(name) });
}
