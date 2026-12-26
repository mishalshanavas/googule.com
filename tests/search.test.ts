import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SearchBox } from '../apps/web/components/brand';
import { RelatedSearches, ResultCards } from '../apps/web/components/results';
import { SearchNavigation, searchView, selectResults } from '../apps/web/components/search-navigation';
import { demoProfiles } from '../packages/shared/demo-profiles';
import { firstName, searchPath, searchSubmissionPath, webSearchUrl } from '../packages/shared/profile';

test('the home search form submits only to Googule', () => {
  const html = renderToStaticMarkup(createElement(SearchBox, { home: true }));
  assert.match(html, /<form[^>]*action="\/search"/);
  assert.match(html, /name="q"/);
  assert.doesNotMatch(html, /formaction=|google\.com/i);
});

test('external searches send only the normalized query, even with reserved characters', () => {
  const query = '  Hai & tea #1?  ';
  const submitted = new URL(searchSubmissionPath(query), 'https://googule.com');
  const url = new URL(webSearchUrl(firstName(submitted.searchParams)));
  assert.equal(url.origin, 'https://www.google.com');
  assert.equal(url.pathname, '/search');
  assert.deepEqual([...url.searchParams], [['q', 'hai & tea #1?']]);
  assert.equal(url.hash, '');
});

test('submitted searches add fixed decoration while share links stay clean', () => {
  const query = '  Maple & QUILL  ';
  const url = new URL(searchSubmissionPath(query), 'https://googule.com');
  assert.equal(url.pathname, '/search');
  assert.deepEqual([...url.searchParams].filter(([key]) => key !== 'ctx' && key !== 'render'), [
    ['q', 'maple & quill'], ['oq', 'Maple & QUILL'], ['view', 'all'],
    ['sort', 'default'], ['layout', 'results'], ['filters', 'none'],
  ]);
  const otherSearch = new URL(searchSubmissionPath('different name'), url.origin);
  assert.equal(url.searchParams.get('ctx'), 'vN7wQ2aL8mJ4cR0x');
  assert.equal(url.searchParams.get('ctx'), otherSearch.searchParams.get('ctx'));
  const decoration = url.searchParams.get('render') ?? '';
  assert.match(decoration, /^[a-z0-9]{300,}$/i);
  assert.equal(decoration, otherSearch.searchParams.get('render'));
  assert.equal(firstName(url.searchParams), 'maple & quill');
  assert.equal(searchPath(query), '/search?q=maple+%26+quill');
});

test('the results search field exposes voice input, image text, and AI Mode', () => {
  const html = renderToStaticMarkup(createElement(SearchBox, { initial: 'Maple Quill', onAsk: () => {}, askOpen: true }));
  assert.match(html, /type="button"[^>]*aria-label="Voice input"/);
  assert.match(html, /type="button"[^>]*aria-label="Read text from an image"/);
  assert.match(html, /aria-label="AI Mode" aria-expanded="true" aria-controls="profile-ask"/);
});

test('related searches for Maple Quill stay on Googule', () => {
  const profile = demoProfiles['Maple Quill'];
  const html = renderToStaticMarkup(createElement(RelatedSearches, { name: 'maple quill', panel: profile.panel }));
  const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(hrefs.includes('/search?q=maple+quill+background'));
  assert.ok(hrefs.every((href) => href.startsWith('/search?q=')));
});

test('result favicons use distinct local marks and stay consistent for the same site', () => {
  const [library, fieldNotes] = demoProfiles['Maple Quill'].results;
  const html = renderToStaticMarkup(createElement(ResultCards, {
    results: [library, fieldNotes, { ...library, displayUrl: 'https://www.matchbox-library.example/catalog' }],
  }));
  const icons = [...html.matchAll(/<img src="\/source-favicons\/([\w-]+)\.png"/g)].map((match) => match[1]);
  assert.deepEqual(icons, ['matchbox-library', 'field-notes', 'matchbox-library']);
  assert.match(html, /class="source-name">Matchbox Library</);
  assert.match(html, /class="display-url">www\.matchbox-library\.example › catalog</);

  const fallback = renderToStaticMarkup(createElement(ResultCards, {
    results: [{ ...library, displayUrl: 'https://story.example/catalog' }],
  }));
  assert.match(fallback, /class="source-mark"[^>]*>ST<\/span>/);
});

test('search sections link to local views with the active section and sort order', () => {
  const html = renderToStaticMarkup(createElement(SearchNavigation, { name: 'Maple Quill', view: 'videos', newest: true }));
  for (const label of ['All', 'Images', 'Shopping', 'Videos', 'Maps', 'Short videos', 'More', 'Tools']) {
    assert.match(html, new RegExp('>' + label + '<'));
  }
  assert.match(html, /href="\/search\?q=maple\+quill&amp;view=videos&amp;sort=newest" aria-current="page"/);
  assert.equal(searchView(new URLSearchParams('tbm=isch')), 'images');
  assert.equal(searchView(new URLSearchParams('view=unknown')), 'all');
});

test('section filters keep general results in All and Tools sorts dated results first', () => {
  const [library, workshop] = demoProfiles['Maple Quill'].results;
  const general = { title: 'About Maple', displayUrl: 'matchbox-library.example/about', snippet: 'A general result.' };
  const published = [general, library, workshop];
  assert.deepEqual(selectResults(published, 'videos', false), [workshop]);
  assert.deepEqual(selectResults(published, 'maps', false), []);
  assert.deepEqual(selectResults(published, 'all', true), [workshop, general, library]);
  assert.deepEqual(published, [general, library, workshop]);
});
