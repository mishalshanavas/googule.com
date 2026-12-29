import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProfileDashboard } from '../apps/web/components/profile-dashboard';
import { ProfileTabs, profileTabs } from '../apps/web/components/profile-tabs';
import { BlockHandle, reorder } from '../apps/web/components/block-handle';
import { AddFields } from '../apps/web/components/add-fields';
import { AboutFields, PanelFields, editableLists } from '../apps/web/components/panel-fields';
import { ProfileHighlights, ProfileLinks } from '../apps/web/components/profile-highlights';
import { PeopleAlsoAsk, RelatedSearches, ResultCards, ResultSource } from '../apps/web/components/results';
import { parseDraft } from '../apps/api/profile-draft';
import { hasResultContent, parseBrowserDraft, profileText, remapPhotos, type BrowserDraft } from '../apps/web/components/editor-state';
import { type Profile, MAX_PROFILE_BYTES, validDisplayUrl, validSearchPhrase } from '../packages/shared/profile';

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

test('reordering moves the chosen block without mutating other blocks or the source list', () => {
  const order = [0, 1, 2, 3];
  assert.deepEqual(reorder(order, 0, 2), [1, 2, 0, 3]);
  assert.deepEqual(reorder(order, 3, 1), [0, 3, 1, 2]);
  assert.deepEqual(order, [0, 1, 2, 3]);
  const props = { group: 'photos', index: 0, label: 'photo 1', move() {} };
  assert.equal(renderToStaticMarkup(createElement(BlockHandle, { ...props, count: 1 })), '');
  assert.match(renderToStaticMarkup(createElement(BlockHandle, { ...props, count: 2 })), /aria-label="Reorder photo 1"/);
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

test('dashboard exposes the active section and a single current publishing step', () => {
  const navigation = createElement(ProfileTabs, { active: 'identity', select: () => {}, counts: { results: 2 } });
  const render = (review: boolean, published: boolean) => renderToStaticMarkup(createElement(ProfileDashboard, {
    children: 'Editor', editing: false, toolbar: 'River', review, published, navigation: !review && !published && navigation,
  }));
  const build = render(false, false);
  assert.match(build, /aria-controls="desk-nav"/);
  assert.equal(build.match(/<button[^>]+aria-controls="(?:identity|results|panel|photo|questions|links)"/g)?.length, profileTabs.length);
  assert.match(build, /aria-controls="identity" aria-current="location"/);
  for (const [html, label] of [[build, 'Build'], [render(true, false), 'Review'], [render(true, true), 'Publish']]) {
    assert.equal(html.match(/aria-current="step"/g)?.length, 1);
    assert.ok(html.split('aria-current="step"')[1].split('</li>')[0].includes(label));
    if (label !== 'Build') assert.doesNotMatch(html, /role="tablist"/);
  }
});

test('create keeps profile options but has no separate results tab', () => {
  const html = renderToStaticMarkup(createElement(ProfileTabs, {
    active: 'identity', select: () => {}, counts: {},
  }));
  assert.doesNotMatch(html, /role="tab"/);
  for (const id of ['identity', 'results', 'photo', 'panel', 'links', 'questions']) {
    assert.ok(html.includes('aria-controls="' + id + '"'));
  }
});

test('inline edits keep the original result index after search groups stories', () => {
  const story = { ...result, title: 'A story', category: 'stories' as const };
  const originalResults = [result, { ...result, title: 'Another page' }, story];
  const cards = { results: [story], start: 1, originalResults };
  const plain = renderToStaticMarkup(createElement(ResultCards, cards));
  const editable = renderToStaticMarkup(createElement(ResultCards, {
    ...cards, renderResult: (index, content) => {
      assert.equal(index, 2);
      return content;
    },
  }));
  assert.equal(editable.replace(' data-result-index="2"', ''), plain);
  assert.match(editable, /data-result-index="2"/);
  assert.doesNotMatch(plain, /data-result-index|Edit result/);
});

test('inline source uses the search icon and keeps special addresses editable', () => {
  for (const displayUrl of ['github.com/river', 'profile.example', 'playground.example/story', '']) {
    const html = renderToStaticMarkup(createElement(ResultSource, {
      displayUrl, addressField: createElement('input', { defaultValue: displayUrl }),
    }));
    assert.match(html, /<input/);
    assert.doesNotMatch(html, /<a |<button/);
    if (displayUrl.startsWith('github')) assert.match(html, /github.ico/);
  }
});

test('editable suggestions match search without storing a copy of automatic content', () => {
  const profile: Profile = {
    results: [{ ...result, displayUrl: 'github.com/river' }, { ...result, displayUrl: 'github.com/river-two' }],
    panel: { title: 'River', description: 'A'.repeat(450), facts: [{ label: 'Location', value: 'Portland' }] },
  };
  const before = JSON.stringify(profile);
  const defaults = editableLists(profile, 'River');
  assert.equal(defaults.questions[0].answer, profile.panel?.description);
  assert.equal(defaults.questions[1].question, 'Where is River based?');
  assert.deepEqual(defaults.socialLinks, ['github.com/river']);
  assert.equal(defaults.relatedSearches[0], 'River location');
  assert.equal(JSON.stringify(profile), before);
  const custom = { ...profile, panel: { ...profile.panel!, relatedSearches: ['River studio'], questions: [{ question: 'Why?', answer: 'For fun.' }] } };
  assert.deepEqual(editableLists(custom, 'River').questions, custom.panel.questions);
  assert.deepEqual(editableLists(custom, 'River').relatedSearches, ['River studio']);
});

test('custom websites and hidden lists survive draft restore and JSON import', () => {
  const profile: Profile = {
    results: [result],
    panel: {
      title: 'River', description: 'Studio', website: 'river.studio',
      socialLinks: ['github.com/river'], questions: [{ question: 'Where?', answer: 'Portland' }],
      hiddenSections: ['questions', 'socialLinks', 'relatedSearches'],
    },
  };
  assert.deepEqual(parseBrowserDraft(JSON.stringify({ ...draft, profile })).profile, profile);
  assert.deepEqual(parseDraft(profileText('River', profile)), { ...profile, name: 'River' });
  assert.equal(renderToStaticMarkup(createElement(PeopleAlsoAsk, profile)), '');
  assert.equal(renderToStaticMarkup(createElement(ProfileLinks, { profile })), '');
  assert.equal(renderToStaticMarkup(createElement(RelatedSearches, { name: 'River', panel: profile.panel })), '');
  for (const patch of [{ website: 'javascript:alert(1)' }, { website: '127.0.0.1' }, { hiddenSections: ['unknown'] }]) {
    assert.throws(() => parseDraft({ name: 'River', results: [result], panel: { ...profile.panel, ...patch } }));
  }
});

test('only the creator gets inline text fields for featured results and facts', () => {
  const props = {
    label: 'River', pictures: [],
    profile: { results: [{ ...result, featured: true }], panel: {
      title: 'River', description: 'Studio', facts: [{ label: 'Location', value: 'Portland' }],
    } },
  };
  const preview = renderToStaticMarkup(createElement(ProfileHighlights, {
    ...props, edit: { result() {}, fact() {}, photo() {}, thumbnail() {}, credit() {} },
  }));
  assert.match(preview, /aria-label="Highlight 1 title"/);
  assert.match(preview, /aria-label="Highlight fact 1 label"/);
  assert.match(preview, /aria-label="Highlight fact 1 value"/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(ProfileHighlights, props)), /preview-text|textarea/);
});


test('the editable preview places the controls in the profile text and keeps draft rows addressable', () => {
  const panel = { title: 'River', description: 'Maker', facts: [{ label: 'Office', value: 'Paris' }],
    socialLinks: ['github.com/river'], relatedSearches: ['River studio', ''], questions: [{ question: 'Where?', answer: 'Paris' }] };
  const defaults = editableLists({ results: [result], panel }, panel.title);
  const about = renderToStaticMarkup(createElement(AboutFields, { panel, update() {}, hide() {} }));
  assert.match(about, /<p><textarea[^>]*aria-label="Description"[^>]*>Maker<\/textarea>/);
  assert.match(about, /<dt><textarea[^>]*aria-label="Fact 1 label"/);
  assert.match(about, /<dd><textarea[^>]*aria-label="Fact 1 value"/);
  const lists = (['questions', 'socialLinks', 'relatedSearches'] as const).map(field =>
    renderToStaticMarkup(createElement(PanelFields, { field, defaults, panel, update() {} }))).join('');
  assert.match(lists, /<summary><textarea[^>]*aria-label="Question 1"/);
  assert.match(lists, /aria-label="Answer 1"/);
  assert.match(lists, /aria-label="Social profile 1"/);
  assert.match(lists, /aria-label="Related search 2"/);
  assert.doesNotMatch(about + lists, /preview-block|block-fields/);
});

test('a single field picker includes custom facts, results and lists', () => {
  const html = renderToStaticMarkup(createElement(AddFields, {
    add() {}, disabled: false, counts: { featured: 0, result: 1, photo: 0, facts: 10, questions: 0, socialLinks: 0, relatedSearches: 0 },
  }));
  assert.match(html, /aria-label="Add fields"/);
  assert.match(html, /Custom fact<small>Full/);
  for (const label of ['Search result', 'Subtitle', 'Social profile', 'Question and answer', 'Related search', 'Photo credit']) {
    assert.ok(html.includes(label));
  }
});
