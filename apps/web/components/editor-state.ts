import { optionalSections, MAX_PHOTOS, MAX_RESULTS, isResultCategory, type Panel, type Profile, type Result } from '../../../packages/shared/profile';
import type { DraftPhoto } from '../../../packages/shared/profile-draft';
import { creationMethods, type CreationMode } from './creation-methods';
import { profileTabs, type ProfileSection } from './profile-tabs';

export interface BrowserDraft {
  version: string;
  name: string;
  source: string;
  profile: Profile;
  hiddenPanel?: Panel;
  gallery: string[];
  suggestions: DraftPhoto[];
  linkedSources: string[];
  keywords: string[];
  tagText: string;
  mode: CreationMode;
  section: ProfileSection;
  origin?: 'ai' | 'import';
  autoThumbnails: boolean;
}

const string = (value: unknown): value is string => typeof value === 'string';
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(string);
const validCategory = (value: unknown) => value === undefined || value === '' || isResultCategory(value);
const optional = (value: unknown) => value === undefined || string(value);

function validPanel(panel?: Panel) {
  return panel === undefined || (!!panel && string(panel.title) && string(panel.description) &&
    optional(panel.website) &&
    (panel.hiddenSections === undefined || (Array.isArray(panel.hiddenSections) && panel.hiddenSections.every(key => optionalSections.includes(key)))) &&
    optional(panel.subtitle) && optional(panel.source) && optional(panel.photoCredit) &&
    (panel.socialLinks === undefined || strings(panel.socialLinks)) &&
    (panel.relatedSearches === undefined || strings(panel.relatedSearches)) &&
    (panel.facts === undefined || (Array.isArray(panel.facts) && panel.facts.every(f => string(f?.label) && string(f?.value)))) &&
    (panel.questions === undefined || (Array.isArray(panel.questions) && panel.questions.every(q => string(q?.question) && string(q?.answer)))));
}

// Saved work can be incomplete. Check its shape before putting any part of it into React state.
export function parseBrowserDraft(raw: string): BrowserDraft {
  const d: BrowserDraft = JSON.parse(raw);
  if (!string(d?.version) || !string(d.name) || !string(d.source) || !string(d.tagText) ||
      typeof d.autoThumbnails !== 'boolean' || (d.origin !== undefined && d.origin !== 'ai' && d.origin !== 'import') ||
      !strings(d.keywords) || !strings(d.gallery) || d.gallery.length > MAX_PHOTOS ||
      !strings(d.linkedSources) || !d.linkedSources.every(link => /^https:\/\//i.test(link)) ||
      !Array.isArray(d.suggestions) || !d.suggestions.every(p => string(p?.source) && string(p?.base64)) ||
      !creationMethods.some(m => m.id === d.mode) || !profileTabs.some(t => t.id === d.section) ||
      !Array.isArray(d.profile?.results) || d.profile.results.length > MAX_RESULTS ||
      !validPanel(d.profile.panel) || !validPanel(d.hiddenPanel) ||
      !d.profile.results.every(r => string(r?.title) && string(r?.displayUrl) && string(r?.snippet) &&
        optional(r.date) && validCategory(r.category) &&
        (r.featured === undefined || typeof r.featured === 'boolean') &&
        r.url === undefined && r.favicon === undefined &&
        (r.thumbnail === undefined || (Number.isInteger(r.thumbnail) && r.thumbnail >= 0 && r.thumbnail < d.gallery.length)))) {
    throw new Error('Invalid browser draft');
  }
  return d;
}

export function hasResultContent(result: Result) {
  return !!(result.title || result.displayUrl || result.snippet || result.date || result.category ||
    result.featured || result.thumbnail !== undefined);
}

export function remapPhotos(results: Result[], order: number[]) {
  return results.map(result => {
    if (result.thumbnail === undefined) return result;
    const thumbnail = order.indexOf(result.thumbnail);
    return { ...result, thumbnail: thumbnail < 0 ? undefined : thumbnail };
  });
}

export function profileText(name: string, profile: Profile) {
  const results = profile.results.map(({ thumbnail, ...result }) => result);
  return JSON.stringify({ name: name.trim(), results, panel: profile.panel }, null, 2);
}
