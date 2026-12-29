import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDraft } from '../apps/api/profile-draft';
import { hasResultContent, parseBrowserDraft, profileText, remapPhotos, type BrowserDraft } from '../apps/web/components/editor-state';
import { MAX_PROFILE_BYTES, validDisplayUrl, validSearchPhrase } from '../packages/shared/profile';

const blank = { title: '', snippet: '', displayUrl: '' };
const result = { title: 'My work', snippet: 'Read more', displayUrl: 'work.example' };
const draft: BrowserDraft = {
  version: 'v1', name: 'River', keywords: ['river studio'], tagText: 'pending', source: 'Bio',
  profile: { results: [blank] }, gallery: [], suggestions: [], linkedSources: [],
  hiddenPanel: { title: 'River', description: 'Saved while disabled' },
  mode: 'manual', section: 'results', autoThumbnails: false,
};

test('incomplete drafts retain disabled About fields and pending keywords', () => {
  assert.deepEqual(parseBrowserDraft(JSON.stringify(draft)), draft);
});

for (const [label, patch] of Object.entries({
  'unknown section': { section: 'deleted' },
  'unknown mode': { mode: 'other' },
  'missing result text': { profile: { results: [{}] } },
  'invalid gallery index': { profile: { results: [{ ...result, thumbnail: 0 }] } },
  'invalid question': { hiddenPanel: { ...draft.hiddenPanel, questions: [null] } },
  'invalid photo suggestion': { suggestions: [{}] },
  'missing keywords': { keywords: null },
  'invalid linked source': { linkedSources: ['data:text/plain,hello'] },
})) test('rejects browser draft with ' + label, () => {
  assert.throws(() => parseBrowserDraft(JSON.stringify({ ...draft, ...patch })));
});

test('playful inserts only replace untouched empty rows', () => {
  assert.equal(hasResultContent(blank), false);
  for (const patch of [{ featured: true }, { thumbnail: 0 }, { date: '2026-01-01' }]) {
    assert.equal(hasResultContent({ ...blank, ...patch }), true);
  }
});

test('changing the main photo and removing one preserve other thumbnail assignments', () => {
  const results = [0, 1, 2].map(thumbnail => ({ ...result, thumbnail }));
  const moved = remapPhotos(results, [2, 0, 1]);
  assert.deepEqual(moved.map(r => r.thumbnail), [1, 2, 0]);
  assert.deepEqual(remapPhotos(moved, [0, 2]).map(r => r.thumbnail), [undefined, 1, 0]);
});

test('text export round trips without gallery references', () => {
  const profile = { results: [{ ...result, thumbnail: 0 }] };
  assert.deepEqual(parseDraft(profileText(' River ', profile)), { name: 'River', results: [result] });
  assert.equal(profile.results[0].thumbnail, 0);
});

test('name metadata does not reduce the 12 KiB import allowance', () => {
  const profile = { results: Array.from({ length: 30 }, () => ({ ...result, snippet: 'a'.repeat(320) })) };
  const remaining = MAX_PROFILE_BYTES - Buffer.byteLength(JSON.stringify(profile));
  assert.ok(remaining >= 0 && remaining < 30 * 90);
  for (let i = 0; i < remaining; i++) profile.results[i % 30].title += 'b';
  assert.deepEqual(parseDraft(profileText('River', profile)), { name: 'River', ...profile });
  profile.results[0].title += 'x';
  assert.throws(() => parseDraft(profileText('River', profile)), /12 KiB/);
});

test('editor uses publish rules for malformed addresses and invisible search characters', () => {
  assert.ok(validDisplayUrl('work.example'));
  assert.ok(!validDisplayUrl('example.com:bad'));
  assert.ok(!validDisplayUrl('example.com/\\path'));
  assert.ok(!validSearchPhrase('ab\u200bcd'));
  assert.ok(!validSearchPhrase('#river'));
  assert.ok(validSearchPhrase('नदी'));
});
